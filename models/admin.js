const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");

// Preserve the model key used by existing sponsor and reviewer references.
// Only the physical collection changes, and only in the opt-in admin store.
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true },
  phone: String,
  password: { type: String, required: true, select: false, minlength: 12,
    validate: value => Buffer.byteLength(value) <= 72 },
  role: { type: String, enum: ["admin"], required: true, immutable: true },
  referralCode: { type: String, required: true, unique: true },
  referral_id: { type: String, required: true, unique: true },
  sessionVersion: { type: String, required: true, select: false, default: randomUUID }
}, { collection: "admins", timestamps: true });

schema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 12);
  this.sessionVersion = randomUUID();
});
schema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model("user", schema, "admins");
