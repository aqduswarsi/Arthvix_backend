const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      match: /^[0-9]{10}$/,
      sparse: true,
      unique: true,
    },
    state: { type: String, trim: true },
    password: { type: String, required: true, minlength: 6, select: false },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    referralCode: { type: String, unique: true, sparse: true },
    referral_id: { type: String, unique: true, sparse: true, index: true },
    added_by: { type: String, default: "", index: true },
    referredBy: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "referredByModel",
      default: null,
    },
    referredByModel: {
      type: String,
      enum: ["user", "Member"],
      default: "user",
    },
  },
  { timestamps: true },
);

// hash the password before saving
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
});

// compare the password at login
userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

// Keep legacy databases unchanged until the operator has verified recovery.
module.exports = process.env.ADMIN_STORAGE === "admins"
  ? require("./admin")
  : mongoose.model("user", userSchema);
