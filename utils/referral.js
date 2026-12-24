const User = require("../models/user");
const Member = require("../models/member");

// unique across BOTH admins and members
const generateUniqueCode = async (prefix) => {
  for (let i = 0; i < 10; i++) {
    const code = prefix + Math.floor(100000 + Math.random() * 900000);
    const [inUsers, inMembers] = await Promise.all([
      User.exists({ $or: [{ referral_id: code }, { referralCode: code }] }),
      Member.exists({ $or: [{ referral_id: code }, { referralCode: code }] }),
    ]);
    if (!inUsers && !inMembers) return code;
  }
  throw new Error("Could not generate a unique referral code");
};

// returns the admin's ONE permanent code, creating it only the first time
const ensureAdminReferral = async (adminUser) => {
  const current = await User.findById(adminUser._id).select("referralCode referral_id");
  if (current && (current.referral_id || current.referralCode)) {
    const code = current.referral_id || current.referralCode;
    if (current.referralCode !== code || current.referral_id !== code) {
      await User.updateOne({ _id: current._id }, { $set: { referralCode: code, referral_id: code } });
    }
    return code;
  }

  const code = await generateUniqueCode("ADM");
  const updated = await User.findOneAndUpdate(
    {
      _id: adminUser._id,
      referral_id: { $in: [null, ""] },
    },
    { $set: { referralCode: code, referral_id: code } },
    { returnDocument: "after" },
  );

  // another request may have saved a code at the same moment, so re-read
  const saved =
    updated || (await User.findById(adminUser._id).select("referralCode referral_id"));
  const savedCode = saved && (saved.referral_id || saved.referralCode);
  if (!savedCode) {
    throw new Error(
      "referralCode is not in the User model, so it cannot be saved",
    );
  }
  return savedCode;
};

const generateMemberId = async () => {
  for (let i = 0; i < 10; i++) {
    const id = "ARB" + Math.floor(100000 + Math.random() * 900000);

    if (!(await Member.exists({ memberId: id }))) {
      return id;
    }
  }

  throw new Error("Could not generate a unique member id");
};

module.exports = { generateUniqueCode, ensureAdminReferral, generateMemberId };
