const crypto = require("crypto");
const Course = require("../models/course");
const CoursePurchase = require("../models/coursePurchase");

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
  await CoursePurchase.exists({ buyerId, buyerRole, course: courseId, status: "paid" })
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

    if (purchase.status === "paid") {
      return res.status(200).json({ success: true, message: "Course is already unlocked", courseId: purchase.course });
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

    purchase.razorpayPaymentId = paymentId;
    purchase.status = "paid";
    purchase.paidAt = new Date();
    await purchase.save();

    return res.status(200).json({
      success: true,
      message: "Payment verified and course unlocked",
      courseId: purchase.course,
      paymentId,
      orderId
    });
  } catch (error) {
    console.error("Verify course payment error:", error.message);
    return res.status(error.status || 500).json({ success: false, message: error.message });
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
