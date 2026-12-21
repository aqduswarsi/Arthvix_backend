const mongoose = require("mongoose");

const courseRefundSchema = new mongoose.Schema(
  {
    coursePurchaseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CoursePurchase",
      required: true,
      index: true
    },
    razorpayRefundId: { type: String, required: true, unique: true },
    razorpayPaymentId: { type: String, required: true, index: true },
    amount: { type: Number, min: 1, required: true },
    currency: { type: String, default: "INR" },
    status: { type: String, enum: ["pending", "processed", "failed"], default: "pending", index: true },
    processedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

module.exports = mongoose.model("CourseRefund", courseRefundSchema);
