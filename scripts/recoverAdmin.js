// Offline, insert-only recovery for a deleted admin. No HTTP route and no startup writes.
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");

async function inspect(db, { email, code, expectedDb, legacyDirects }) {
  if (!expectedDb || db.databaseName !== expectedDb) throw Error("Database name mismatch");
  if (!/^ADM[0-9]{6}$/.test(code) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw Error("Specify the original admin email and ADM code");
  }
  const admins = db.collection("admins");
  if (await admins.findOne({}, { projection: { _id: 1 } })) throw Error("An admin already exists. No changes made.");
  if (await db.collection("users").findOne({ role: "admin" }, { projection: { _id: 1 } })) {
    throw Error("Existing legacy admin found. Stop and verify before recovery.");
  }
  const members = db.collection("members");
  if (await members.findOne({ $or: [{ email }, { referralCode: code }, { referral_id: code }] })) {
    throw Error("Member email or referral code collision");
  }
  const links = await members.find({ added_by: code }, { projection: { referredBy: 1, referredByModel: 1 } }).toArray();
  if (links.some(link => link.referredByModel === "Member")) throw Error("Unexpected member sponsor. Review manually.");
  const historical = await db.collection("coursecommissiontransactions").distinct("receiverUserId", {
    receiverRole: "admin", receiverReferralId: code
  });
  const ids = new Set([...links.map(link => link.referredBy), ...historical].filter(Boolean).map(String));
  // Pre-referral-code records need independent confirmation from the KYC reviewer.
  // Only use explicitly verified member IDs. Never infer an admin from a name.
  if (!ids.size && !links.length && legacyDirects?.length) {
    const known = [...new Set(legacyDirects)];
    if (known.length < 2 || known.some(value => !/^ARB[0-9]{6}$/.test(value))) {
      throw Error("Provide two distinct verified member IDs");
    }
    const old = await members.find({
      memberId: { $in: known }, referredByModel: "user", added_by: { $in: [null, ""] }
    }, { projection: { referredBy: 1, memberId: 1 } }).toArray();
    const reviewers = (await members.distinct("bankDetails.kycReviewedBy")).filter(Boolean).map(String);
    if (old.length !== known.length || new Set(old.map(row => row.memberId)).size !== known.length ||
        reviewers.length !== 1 || old.some(row => String(row.referredBy) !== reviewers[0])) {
      throw Error("Legacy sponsor and reviewer evidence is incomplete or conflicting. Nothing written.");
    }
    if (await db.collection("coursecommissiontransactions").findOne({
      receiverRole: "admin", receiverUserId: old[0].referredBy, receiverReferralId: { $ne: code }
    })) throw Error("Original referral code conflicts with commission history");
    ids.add(reviewers[0]);
    links.push(...old);
  }
  if (ids.size !== 1) throw Error("No unambiguous original admin ID. Check a backup. Nothing written.");
  const [id] = ids;
  if (!/^[a-f0-9]{24}$/.test(id)) throw Error("Invalid sponsor ID");
  const _id = new mongoose.Types.ObjectId(id);
  if (await members.findOne({ _id }) || await db.collection("users").findOne({ _id })) {
    throw Error("Original ID is already in use");
  }
  return { _id, directLinks: links.length, database: db.databaseName, email, code };
}

async function recover(db, options) {
  const report = await inspect(db, options);
  if (!options.apply) return report;
  const { name, password, confirmId } = options;
  if (confirmId !== String(report._id)) throw Error("Confirmation ID does not match the dry run");
  if (!name || !password || password.length < 12 || Buffer.byteLength(password) > 72) {
    throw Error("Provide a name and a fresh password of at least 12 characters and at most 72 bytes");
  }
  const now = new Date();
  await db.collection("admins").insertOne({
    _id: report._id, name, email: report.email, role: "admin",
    referralCode: report.code, referral_id: report.code,
    password: await bcrypt.hash(password, 12), sessionVersion: randomUUID(),
    createdAt: now, updatedAt: now
  });
  return { ...report, inserted: true };
}

module.exports = recover;

if (require.main === module) {
  require("dotenv").config();
  const env = process.env;
  (async () => {
    if (!env.MONGO_URI) throw Error("Set MONGO_URI in the backend environment");
    await mongoose.connect(env.MONGO_URI, { autoCreate: false, autoIndex: false });
    const report = await recover(mongoose.connection.db, {
      expectedDb: env.ADMIN_RECOVERY_DB, email: (env.ADMIN_RECOVERY_EMAIL || "").trim().toLowerCase(),
      code: env.ADMIN_RECOVERY_CODE || "", name: env.ADMIN_RECOVERY_NAME?.trim(),
      legacyDirects: env.ADMIN_RECOVERY_DIRECTS?.split(",").map(id => id.trim()),
      password: env.ADMIN_RECOVERY_PASSWORD, confirmId: env.ADMIN_RECOVERY_ID,
      apply: process.argv.length === 3 && process.argv[2] === "--apply"
    });
    console.log(report.inserted ? "Admin inserted" : "Read-only check", report);
  })().catch(error => {
    console.error(error.name === "Error" ? error.message : "Database check failed. Check connection, access and indexes.");
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}
