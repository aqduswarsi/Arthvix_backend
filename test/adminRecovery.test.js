process.env.ADMIN_STORAGE = "admins";
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const recover = require("../scripts/recoverAdmin");
const start = require("../testSupport/localDatabase");
const Admin = require("../models/user");
const Member = require("../models/member");
const Purchase = require("../models/coursePurchase");
const Ledger = require("../models/courseCommissionTransaction");
const { confirmPaidPurchase } = require("../services/commissionService");

test("admin-only recovery preserves referral IDs and blocks old sessions", {
  skip: !process.env.MONGOD_BIN, timeout: 60000
}, async t => {
  const call = await start(t);
  const db = mongoose.connection.db;
  const id = new mongoose.Types.ObjectId();
  const options = { name: "Test Admin", email: "owner@example.test", code: "ADM987654",
    expectedDb: db.databaseName, password: "local-pass-for-test", confirmId: String(id) };
  assert.equal(Admin.collection.name, "admins");
  await assert.rejects(recover(db, options), /unambiguous/);
  const m = await Member.create({ name:"Direct", email:"direct@example.test", phone:"9812345678",
    password:"member-pass", state:"Delhi", memberId:"ARB900000", referredBy:id, referredByModel:"user",
    added_by: options.code, referralCode:"REF991122", referral_id:"REF991122" });
  await assert.rejects(recover(db, { ...options, expectedDb: "another" }), /mismatch/);
  const report = await recover(db, options);
  assert.equal(String(report._id), String(id));
  assert.equal(await Admin.countDocuments(), 0);
  const apply = { ...options, apply: true };
  await assert.rejects(recover(db, { ...apply, confirmId: "wrong" }), /Confirmation/);
  await assert.rejects(recover(db, { ...apply, password: "short" }), /password/);
  await assert.rejects(recover(db, { ...apply, email:m.email }), /collision/);
  await recover(db, apply);
  await assert.rejects(recover(db, apply), /already exists/);
  const login = { email:options.email, password:options.password };
  const token = (await call("/admin/login", login, null, 200)).token;
  const old = jwt.sign({ id, role:"admin" }, process.env.JWT_SECRET);
  await call("/auth/me", undefined, old, 401);
  await call("/auth/login", login, null, 401);
  const { user } = await call("/auth/me", undefined, token);
  assert.equal(user.role, "admin");
  assert.equal(user.password, undefined);
  assert.equal(user.sessionVersion, undefined);
  assert.equal((await call("/admin/referral-code", undefined, token)).referralCode, options.code);
  const tree = (await call("/genealogy/admin/tree", undefined, token)).tree;
  assert.equal(tree.length, 1);
  assert.equal(tree[0].children[0].memberId, m.memberId);
  const reg = await call("/auth/register", { name:"New", email:"new@example.test", phone:"9100000000",
    state:"Delhi", password:"another-pass" });
  assert.equal(reg.user.added_by, options.code);
  await call("/admin/referral-code", undefined, reg.token, 403);
  const purchase = await Purchase.create({ buyerRole:"member", buyerId:m._id,
    course:new mongoose.Types.ObjectId(), amount:10000, razorpayOrderId:"local" });
  await confirmPaidPurchase(purchase._id, { id:"local-payment" });
  assert.equal(await Ledger.countDocuments({ receiverUserId:id, receiverRole:"admin", generation:1 }), 1);
  const short = await call("/admin/change-password", { newPassword: "abcde", confirmPassword: "abcde" }, token, 400, "PUT");
  assert.equal(short.message, "Password must be at least 6 characters.");
  const newPassword = "abC@89";
  await call("/admin/change-password", { newPassword, confirmPassword:newPassword }, token, 200, "PUT");
  await call("/auth/me", undefined, token, 401);
  await call("/admin/login", { ...login, password:newPassword }, null, 200);
  assert.equal((await db.listCollections({ name:"users" }).toArray()).length, 0);
  assert.equal(await Admin.countDocuments(), 1);
  assert.equal(await Member.countDocuments(), 2);
});

test("legacy sponsors require two verified directs and independent KYC evidence", {
  skip: !process.env.MONGOD_BIN, timeout: 60000
}, async t => {
  const call = await start(t);
  const db = mongoose.connection.db;
  const id = new mongoose.Types.ObjectId();
  const options = { name: "Legacy", email: "legacy@example.test", code: "ADM123456",
    expectedDb: db.databaseName, password: "local-legacy-test", confirmId: String(id),
    legacyDirects: ["ARB900001", "ARB900002"] };
  await db.collection("members").insertMany(options.legacyDirects.map((memberId,i) => ({
    memberId, email: i+"@example.test", phone:"981234567"+i, referralCode:"REF12345"+i,
    referredBy: id, referredByModel: "user"
  })));
  await assert.rejects(recover(db, options), /reviewer evidence/);
  await db.collection("members").updateOne({ memberId:"ARB900001" }, { $set: { "bankDetails.kycReviewedBy":id } });
  await assert.rejects(recover(db, { ...options, legacyDirects:undefined }), /unambiguous/);
  assert.equal((await recover(db, options)).directLinks, 2);
  assert.equal(await Admin.countDocuments(), 0);
  await recover(db, { ...options, apply:true });
  const token = (await call("/admin/login", { email:options.email, password:options.password }, null, 200)).token;
  const tree = (await call("/genealogy/admin/tree", undefined, token)).tree;
  assert.equal(tree[0].children.length, 2);
});
