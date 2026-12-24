if (require.main === module) require("dotenv").config();
// Stop writers and back up the DB before --apply. Default mode only checks records.
// Requires a replica set or sharded cluster for the atomic move.
const mongoose = require("mongoose");
const Member = require("../models/member");
if (process.env.ADMIN_STORAGE === "admins") {
  throw new Error("Legacy script disabled for dedicated admins. Use scripts/recoverAdmin.js.");
}
const User = require("../models/user");
const Purchase = require("../models/coursePurchase");
const Commission = require("../models/courseCommissionTransaction");
const { generateMemberId, generateUniqueCode } = require("../utils/referral");

async function unifyMembers(apply = false) {
  const session = await mongoose.startSession();
  try {
    const run = async () => {
      const users = await User.find({ role: "user" }).select("+password").session(session).lean();
      const members = await Member.find().select("memberId email phone referralCode referral_id").session(session).lean();
      const admins = await User.find({ role: "admin" }).session(session).lean();
      const issues = [];
      const used = new Map();
      for (const row of [...admins, ...members, ...users]) {
        for (const [key, value] of Object.entries({
          id: row._id, email: row.email?.trim().toLowerCase(), phone: row.phone,
          memberId: row.memberId, code: row.referral_id || row.referralCode
        })) {
          if (!value) continue;
          const field = key + ":" + value;
          if (used.has(field)) issues.push([row._id, used.get(field), "duplicate " + key]);
          used.set(field, row._id);
        }
        if (row.referral_id && row.referralCode && row.referral_id !== row.referralCode) {
          issues.push([row._id, "conflicting referral codes"]);
        }
      }
      for (const row of users) {
        if (!row.name || !row.email || !row.state || !row.password || !/^[0-9]{10}$/.test(row.phone || "")) {
          issues.push([row._id, "incomplete profile"]);
        }
      }
      const missing = members.filter(row => !row.memberId);
      const report = { legacyUsers: users.length, missingIds: missing.length, issues };
      if (!apply || issues.length) return report;
      async function unique(key, make) {
        for (let i = 0; i < 10; i++) {
          const value = await make();
          if (used.has(key + ":" + value)) continue;
          used.set(key + ":" + value, true);
          return value;
        }
        throw Error("Cannot allocate " + key);
      }
      for (const row of missing) {
        await Member.updateOne({ _id: row._id }, { memberId: await unique("memberId", generateMemberId) }, { session });
      }
      const ids = users.map(row => row._id);
      if (!ids.length) return report;
      for (const { role, ...row } of users) {
        const code = row.referral_id || row.referralCode || await unique("code", () => generateUniqueCode("REF"));
        const doc = new Member({ ...row, memberId: row.memberId || await unique("memberId", generateMemberId),
          referralCode: code, referral_id: code });
        await doc.validate();
        // Insert the existing password hash without invoking the new-password hook.
        await Member.collection.insertOne(doc.toObject(), { session });
      }
      await Member.updateMany({ referredBy: { $in: ids }, referredByModel: "user" },
        { $set: { referredByModel: "Member" } }, { session });
      await Purchase.updateMany({ buyerId: { $in: ids }, buyerRole: "user" },
        { $set: { buyerRole: "member" } }, { session });
      await Commission.collection.updateMany({ receiverUserId: { $in: ids }, receiverRole: "user" },
        [{ $set: { receiverMemberId: "$receiverUserId", receiverUserId: null, receiverRole: "member" } }], { session });
      const moved = await User.deleteMany({ _id: { $in: ids }, role: "user" }, { session });
      if (moved.deletedCount !== ids.length) throw Error("Source changed, rolling back");
      return report;
    };
    return apply ? await session.withTransaction(run) : await run();
  } finally {
    await session.endSession();
  }
}

module.exports = unifyMembers;
if (require.main === module) {
  const apply = process.argv.includes("--apply");
  mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false })
    .then(() => unifyMembers(apply))
    .then(report => {
      console.log({ applied: apply && !report.issues.length, ...report });
      if (report.issues.length) process.exitCode = 1;
    }).catch(error => { console.error(error.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect());
}
