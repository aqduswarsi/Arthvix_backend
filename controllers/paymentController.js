const crypto = require("crypto");
const Course = require("../models/course");
const CoursePurchase = require("../models/coursePurchase");
const CourseRefund = require("../models/courseRefund");
const commissionService = require("../services/commissionService");

const getRazorpayConfig = () => ({
  keyId: process.env.RAZORPAY_KEY_ID,
  keySecret: process.env.RAZORPAY_KEY_SECRET
});

const razorpayRequest = async (method, endpoint, body) => {
  const { keyId, keySecret } = getRazorpayConfig();
  const response = await fetch(`https://api.razorpay.com/v1${endpoint}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      "Content-Type": "application/json"
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error?.description || "Razorpay request failed");
    error.status = response.status;
    throw error;
  }
  return data;
};

const hasPaidCourse = async (buyerId, buyerRole, courseId) => Boolean(
  await CoursePurchase.exists({ buyerId, buyerRole, course: courseId, status: { $in: ["paid", "partially_refunded"] } })
);

exports.createCourseOrder = async (req, res) => {
  try {
    const { keyId, keySecret } = getRazorpayConfig();
    if (!keyId || !keySecret) {
      return res.status(503).json({ success: false, message: "Razorpay test keys are not configured" });
    }

    const { courseId } = req.body;
    if (!courseId) {
      return res.status(400).json({ success: false, message: "courseId is required" });
    }

    const course = await Course.findById(courseId);
    if (!course || course.status !== "active") {
      return res.status(404).json({ success: false, message: "Active course not found" });
    }

    if (await hasPaidCourse(req.user._id, req.user.role, course._id)) {
      return res.status(409).json({ success: false, message: "Course is already purchased" });
    }

    const price = Math.max(0, Number(course.coursePrice || 0));
    const discount = Math.min(100, Math.max(0, Number(course.discount || 0)));
    const amount = Math.round(price * (100 - discount));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: "Course must have a price greater than zero" });
    }

    const receipt = `course_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const order = await razorpayRequest("POST", "/orders", {
      amount,
      currency: "INR",
      receipt,
      notes: { buyerId: String(req.user._id), buyerRole: req.user.role, courseId: String(course._id) }
    });

    await CoursePurchase.create({
      buyerId: req.user._id,
      buyerRole: req.user.role,
      course: course._id,
      razorpayOrderId: order.id,
      amount,
      currency: "INR",
      status: "pending"
    });

    return res.status(201).json({
      success: true,
      message: "Razorpay order created",
      data: {
        keyId,
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        courseId: course._id,
        courseName: course.courseName,
        coursePrice: price,
        discount,
        payableAmount: amount / 100,
        prefill: {
          name: req.user.name,
          email: req.user.email,
          contact: req.user.phone || ""
        }
      }
    });
  } catch (error) {
    console.error("Create course order error:", error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

exports.verifyCoursePayment = async (req, res) => {
  try {
    const { keySecret } = getRazorpayConfig();
    if (!keySecret) {
      return res.status(503).json({ success: false, message: "Razorpay test secret is not configured" });
    }

    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ success: false, message: "Razorpay payment fields are required" });
    }

    const purchase = await CoursePurchase.findOne({
      razorpayOrderId: orderId,
      buyerId: req.user._id,
      buyerRole: req.user.role
    });
    if (!purchase) {
      return res.status(404).json({ success: false, message: "Payment order not found for this user" });
    }

    const expected = crypto.createHmac("sha256", keySecret)
      .update(`${purchase.razorpayOrderId}|${paymentId}`)
      .digest();
    const received = Buffer.from(signature, "hex");
    if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
      return res.status(400).json({ success: false, message: "Invalid Razorpay payment signature" });
    }

    const payment = await razorpayRequest("GET", `/payments/${encodeURIComponent(paymentId)}`);
    if (
      payment.order_id !== purchase.razorpayOrderId ||
      payment.amount !== purchase.amount ||
      payment.currency !== purchase.currency
    ) {
      return res.status(400).json({ success: false, message: "Payment does not match the course order" });
    }
    if (payment.status !== "captured") {
      return res.status(409).json({ success: false, message: "Payment is not captured yet", paymentStatus: payment.status });
    }

    const result = await commissionService.confirmPaidPurchase(purchase._id, payment);

    return res.status(200).json({
      success: true,
      message: "Payment verified and course unlocked",
      courseId: result.purchase.course,
      paymentId,
      orderId,
      commissionsGenerated: result.commission.credited
    });
  } catch (error) {
    console.error("Verify course payment error:", error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

exports.initiateCourseRefund = async (req, res) => {
  try {
    const { purchaseId, amountInPaise } = req.body;
    if (!purchaseId) {
      return res.status(400).json({ success: false, message: "purchaseId is required" });
    }
    const purchase = await CoursePurchase.findById(purchaseId);
    if (!purchase || !["paid", "partially_refunded"].includes(purchase.status)) {
      return res.status(404).json({ success: false, message: "Paid course purchase not found" });
    }
    if (!purchase.razorpayPaymentId) {
      return res.status(400).json({ success: false, message: "Purchase has no confirmed Razorpay payment" });
    }

    const pendingRefunds = await CourseRefund.aggregate([
      { $match: { coursePurchaseId: purchase._id, status: "pending" } },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]);
    const remaining = Number(purchase.amount) - Number(purchase.refundedAmount || 0) - (pendingRefunds[0]?.total || 0);
    const refundAmount = amountInPaise === undefined ? remaining : Number(amountInPaise);
    if (!Number.isSafeInteger(refundAmount) || refundAmount < 1 || refundAmount > remaining) {
      return res.status(400).json({ success: false, message: "Refund amount must be a positive paise amount within the remaining paid amount" });
    }

    const receipt = `refund_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const refund = await razorpayRequest(
      "POST",
      `/payments/${encodeURIComponent(purchase.razorpayPaymentId)}/refund`,
      { amount: refundAmount, receipt, notes: { coursePurchaseId: String(purchase._id) } }
    );
    await CourseRefund.updateOne(
      { razorpayRefundId: refund.id },
      { $setOnInsert: {
        coursePurchaseId: purchase._id,
        razorpayRefundId: refund.id,
        razorpayPaymentId: purchase.razorpayPaymentId,
        amount: refund.amount || refundAmount,
        currency: refund.currency || purchase.currency,
        status: "pending",
        processedAt: null
      } },
      { upsert: true }
    );
    if (refund.status === "processed") await commissionService.processRefund(refund);

    return res.status(201).json({
      success: true,
      message: "Refund requested; commission reversals will be applied after Razorpay confirms it",
      refundId: refund.id,
      amountInPaise: refund.amount || refundAmount,
      status: refund.status || "pending"
    });
  } catch (error) {
    console.error("Course refund error:", error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message });
  }
};

exports.handleRazorpayWebhook = async (req, res) => {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!webhookSecret) return res.status(503).json({ success: false, message: "Razorpay webhook secret is not configured" });
    if (!Buffer.isBuffer(req.rawBody)) {
      return res.status(400).json({ success: false, message: "Raw webhook request body is required" });
    }

    const signature = req.get("x-razorpay-signature") || "";
    const expected = crypto.createHmac("sha256", webhookSecret).update(req.rawBody).digest();
    const received = Buffer.from(signature, "hex");
    if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
      return res.status(400).json({ success: false, message: "Invalid Razorpay webhook signature" });
    }

    const event = req.body?.event;
    const payment = req.body?.payload?.payment?.entity;
    const refund = req.body?.payload?.refund?.entity;

    if (event === "payment.captured" && payment?.order_id) {
      const purchase = await CoursePurchase.findOne({ razorpayOrderId: payment.order_id });
      if (purchase && payment.amount === purchase.amount && payment.currency === purchase.currency) {
        await commissionService.confirmPaidPurchase(purchase._id, payment);
      }
    } else if (event === "payment.failed" && payment?.order_id) {
      await commissionService.markPaymentFailed(payment.order_id, payment.id);
    } else if (event === "refund.processed" && refund?.id) {
      await commissionService.processRefund(refund);
    } else if (event === "refund.failed" && refund?.id) {
      await commissionService.failRefund(refund);
    }

    return res.status(200).json({ success: true, received: true });
  } catch (error) {
    console.error("Razorpay webhook error:", error.message);
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getCourseAccess = async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId).select("courseName coursePrice discount");
    if (!course) return res.status(404).json({ success: false, message: "Course not found" });

    const purchased = await hasPaidCourse(req.user._id, req.user.role, course._id);
    return res.status(200).json({
      success: true,
      courseId: course._id,
      purchased,
      coursePrice: course.coursePrice,
      discount: course.discount,
      payableAmount: Math.round(Number(course.coursePrice || 0) * (100 - Number(course.discount || 0))) / 100
    });
  } catch (error) {
    return res.status(400).json({ success: false, message: "Invalid course ID" });
  }
};
