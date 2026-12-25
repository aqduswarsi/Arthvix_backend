
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const memberSchema = new mongoose.Schema(
  {
    walletRevision: { type: Number, select: false },
    withdrawalVersion: { type: Number, select: false },
    memberId: { type: String, required: true, unique: true },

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
      required: true,
      match: /^[0-9]{10}$/,
      unique: true,
    },

    state: { type: String, required: true, trim: true },

    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false,
    },

    package: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Package",
      default: null,
    },

    referralCode: { type: String, unique: true },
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

    paymentMode: {
      type: String,
      enum: ["cash", "online"],
      default: null,
    },

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },

    // ========================================
    // MEMBER BANK DETAILS
    // ========================================

    bankDetails: {
      kycContactNumber: {
        type: String,
        default: "",
      },

      accountType: {
        type: String,
        enum: ["savings", "current"],
        default: "savings",
      },

      bankName: {
        type: String,
        default: "",
      },

      accountHolderName: {
        type: String,
        default: "",
      },

      accountNumberEncrypted: {
        type: String,
        default: "",
        select: false,
      },

      ifscCode: {
        type: String,
        default: "",
      },

      panNumberEncrypted: {
        type: String,
        default: "",
        select: false,
      },

      upiId: {
        type: String,
        default: "",
      },

      passbookPhoto: {
        type: String,
        default: "",
      },

      kycStatus: {
        type: String,
        enum: ["not_submitted", "pending", "approved", "rejected"],
        default: "not_submitted",
      },

      kycRejectionReason: {
        type: String,
        default: "",
      },

      kycReviewedAt: {
        type: Date,
        default: null,
      },

      kycReviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "user",
        default: null,
      },

      updatedAt: {
        type: Date,
        default: null,
      },
    },
  },
  { timestamps: true }
);


// ========================================
// PASSWORD HASHING
// ========================================

memberSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await bcrypt.hash(this.password, 10);
});


// ========================================
// PASSWORD COMPARISON
// ========================================

memberSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};


module.exports = mongoose.model("Member", memberSchema);
