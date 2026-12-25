const Ledger = require("../models/courseCommissionTransaction");
const Withdrawal = require("../models/withdrawal");

// All amounts are integer paise. The commission ledger remains the sole source of earnings.
async function balances(ids, session = null) {
  const wallets = new Map(ids.map(id => [String(id), {
    creditedPaise: 0, reversedPaise: 0, pendingPaise: 0, approvedPaise: 0, paidPaise: 0
  }]));
  const earnings = await Ledger.aggregate([
    { $match: { receiverMemberId: { $in: ids }, receiverRole: "member" } },
    { $group: { _id: { member: "$receiverMemberId", type: "$transactionType" }, sum: { $sum: "$commissionAmount" } } }
  ]).session(session);
  for (const { _id, sum } of earnings)
    wallets.get(String(_id.member))[_id.type === "commission" ? "creditedPaise" : "reversedPaise"] = sum;
  const debits = await Withdrawal.aggregate([
    { $match: { member: { $in: ids }, status: { $ne: "rejected" } } },
    { $group: { _id: { member: "$member", status: "$status" }, sum: { $sum: "$amountPaise" } } }
  ]).session(session);
  for (const { _id, sum } of debits) wallets.get(String(_id.member))[_id.status + "Paise"] = sum;
  for (const w of wallets.values()) {
    w.netAmountPaise = w.creditedPaise - w.reversedPaise;
    w.balancePaise = w.netAmountPaise - w.paidPaise - w.approvedPaise - w.pendingPaise;
    w.availablePaise = Math.max(0, w.balancePaise);
  }
  return wallets;
}
module.exports = { balances };
