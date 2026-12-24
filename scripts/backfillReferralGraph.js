require("dotenv").config();
const mongoose = require("mongoose");
if (process.env.ADMIN_STORAGE === "admins") {
  throw new Error("Legacy script disabled for dedicated admins. Use scripts/recoverAdmin.js.");
}
const User = require("../models/user");
const Member = require("../models/member");
const { ensureAdminReferral, generateUniqueCode } = require("../utils/referral");

const getModelKey = (modelName, id) => `${modelName}:${String(id)}`;

async function backfillReferralGraph() {
  await mongoose.connect(process.env.MONGO_URI);

  const admin = await User.findOne({ role: "admin" });
  if (!admin) throw new Error("An admin account is required before referral backfill.");
  const adminReferralId = await ensureAdminReferral(admin);

  const users = await User.find({});
  const members = await Member.find({});

  for (const document of [...users, ...members]) {
    const code = document.referral_id || document.referralCode || await generateUniqueCode("REF");
    document.referral_id = code;
    document.referralCode = code;
    await document.save();
  }

  const byLegacyId = new Map();
  const byReferralId = new Map();
  for (const user of users) {
    byLegacyId.set(getModelKey("user", user._id), user);
    byReferralId.set(user.referral_id, { document: user, model: "user" });
  }
  for (const member of members) {
    byLegacyId.set(getModelKey("Member", member._id), member);
    byReferralId.set(member.referral_id, { document: member, model: "Member" });
  }

  let linked = 0;
  let roots = 0;
  for (const user of users) {
    if (String(user._id) === String(admin._id)) {
      user.added_by = "";
      await user.save();
      continue;
    }
    let sponsor = user.added_by ? byReferralId.get(user.added_by) : null;
    if (!sponsor && user.referredBy) {
      const model = user.referredByModel || "user";
      const parent = byLegacyId.get(getModelKey(model, user.referredBy));
      if (parent) sponsor = { document: parent, model };
    }
    if (!sponsor) sponsor = { document: admin, model: "user" };
    user.added_by = sponsor.document.referral_id;
    user.referredBy = sponsor.document._id;
    user.referredByModel = sponsor.model;
    await user.save();
    linked += 1;
  }

  for (const member of members) {
    let sponsor = member.added_by ? byReferralId.get(member.added_by) : null;
    if (!sponsor && member.referredBy) {
      const model = member.referredByModel || "user";
      const parent = byLegacyId.get(getModelKey(model, member.referredBy));
      if (parent) sponsor = { document: parent, model };
    }
    if (!sponsor) sponsor = { document: admin, model: "user" };
    member.added_by = sponsor.document.referral_id || adminReferralId;
    member.referredBy = sponsor.document._id;
    member.referredByModel = sponsor.model;
    await member.save();
    linked += 1;
  }

  roots += users.filter((user) => String(user._id) === String(admin._id)).length;
  console.log(`Referral backfill complete. Admin roots: ${roots}, linked accounts: ${linked}.`);
}

backfillReferralGraph()
  .catch((error) => {
    console.error("Referral backfill failed:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState) await mongoose.disconnect();
  });
