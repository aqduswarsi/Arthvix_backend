const mongoose = require("mongoose");

const courseCommissionTransactionSchema = new mongoose.Schema(
  {
    idempotencyKey: { type: String, required: true, unique: true },
    coursePurchaseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CoursePurchase",
      required: true,
      index: true
    },
    courseId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      index: true
    },
    purchasingMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      required: true,
      index: true
    },
    receiverMemberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      default: null,
      index: true
    },
    receiverUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      default: null,
      index: true
    },
    receiverRole: {
      type: String,
      enum: ["member", "user", "admin"],
      required: true
    },
    receiverReferralId: { type: String, required: true, index: true },
    generation: { type: Number, min: 1, max: 6, required: true, index: true },
    commissionPercentage: { type: Number, required: true },
    eligiblePurchaseAmount: { type: Number, min: 0, required: true },
    commissionAmount: { type: Number, min: 0, required: true },
    transactionType: {
      type: String,
      enum: ["commission", "refund_reversal"],
      required: true,
      index: true
    },
    razorpayRefundId: { type: String, default: "", index: true },
    status: {
      type: String,
      enum: ["credited", "reversed"],
      required: true,
      index: true
    },
    currency: { type: String, default: "INR" },
    transactionDate: { type: Date, default: Date.now, required: true }
  },
  { timestamps: true }
);

courseCommissionTransactionSchema.index({ receiverMemberId: 1, transactionDate: -1 });
courseCommissionTransactionSchema.index({ receiverUserId: 1, transactionDate: -1 });

module.exports = mongoose.model("CourseCommissionTransaction", courseCommissionTransactionSchema);
