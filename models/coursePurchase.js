const mongoose = require("mongoose");

const coursePurchaseSchema = new mongoose.Schema(
  {
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true
    },
    buyerRole: {
      type: String,
      enum: ["member", "user"],
      required: true
    },
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      index: true
    },
    razorpayOrderId: {
      type: String,
      required: true,
      unique: true
    },
    razorpayPaymentId: {
      type: String,
      default: "",
      index: true
    },
    amount: {
      type: Number,
      required: true
    },
    currency: {
      type: String,
      default: "INR"
    },
    status: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending",
      index: true
    },
    paidAt: {
      type: Date,
      default: null
    }
  },
  { timestamps: true }
);

coursePurchaseSchema.index({ buyerId: 1, buyerRole: 1, course: 1, status: 1 });

module.exports = mongoose.model("CoursePurchase", coursePurchaseSchema);
