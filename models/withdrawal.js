const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  member: { type: id, required: true },
  memberId: String, name: String,
  amountPaise: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ["pending", "approved", "paid", "rejected"], default: "pending" },
  dueAt: Date, approvedAt: Date, approvedBy: id, closedAt: Date, closedBy: id,
  reference: { type: String, unique: true, sparse: true },
  reason: String, lastFour: String,
  destination: { type: String, select: false }
}, { timestamps: true });
schema.index({ member: 1, _id: -1 });
schema.index({ status: 1, _id: -1 });
module.exports = mongoose.model("Withdrawal", schema);
