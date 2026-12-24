const CoursePurchase = require("../models/coursePurchase");

const activePurchase = { status: { $in: ["paid", "partially_refunded"] }, amount: { $gt: 0 } };

async function hasPurchase(id, role, { session, at } = {}) {
  const query = CoursePurchase.exists({
    ...activePurchase, buyerId: id, buyerRole: role,
    ...(at && { paidAt: { $lte: at } })
  });
  if (session) query.session(session);
  return Boolean(await query);
}

async function requirePurchase(req, res, next) {
  if (req.user.role === "admin" || await hasPurchase(req.user._id, req.user.role)) return next();
  return res.json({
    success: true, locked: true, total: 0, totalGenealogyMembers: 0,
    totalGenealogyAccounts: 0, generations: [], generationCounts: [], tree: null, data: []
  });
}

function payoutStatus(active, kyc, net) {
  if (!active) return "Course purchase required";
  if (kyc !== "approved") return "KYC approval required";
  return net > 0 ? "Eligible for review" : "No net income";
}

module.exports = { activePurchase, hasPurchase, requirePurchase, payoutStatus };
