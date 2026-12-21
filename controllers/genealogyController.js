const CommissionTransaction = require("../models/courseCommissionTransaction");
const {
  getAccountByIdentity,
  getMemberRoot,
  getDescendants,
  summarizeGenerations,
  buildTree,
  makeAccountView
} = require("../services/genealogyService");

const resolveRoot = async (req, memberId) => {
  if (memberId) {
    if (req.user.role !== "admin") return null;
    return getMemberRoot(memberId);
  }
  return getAccountByIdentity(req.user._id, req.user.role);
};

const accountQuery = (root) => root.modelName === "Member"
  ? { receiverMemberId: root.account._id, receiverRole: "member" }
  : { receiverUserId: root.account._id, receiverRole: root.account.role || "user" };

const rupees = (paise) => Math.round(Number(paise || 0)) / 100;

function calculateIncome(transactions) {
  const byGeneration = new Map(Array.from({ length: 6 }, (_, index) => [index + 1, {
    generation: index + 1,
    creditedAmount: 0,
    reversedAmount: 0,
    netAmount: 0
  }]));
  for (const transaction of transactions) {
    const line = byGeneration.get(transaction.generation);
    if (!line) continue;
    if (transaction.transactionType === "refund_reversal") line.reversedAmount += transaction.commissionAmount;
    else line.creditedAmount += transaction.commissionAmount;
  }
  const generations = [...byGeneration.values()].map((line) => {
    line.netAmount = line.creditedAmount - line.reversedAmount;
    return {
      generation: line.generation,
      creditedAmountPaise: line.creditedAmount,
      reversedAmountPaise: line.reversedAmount,
      netAmountPaise: line.netAmount,
      creditedAmount: rupees(line.creditedAmount),
      reversedAmount: rupees(line.reversedAmount),
      netAmount: rupees(line.netAmount)
    };
  });
  const totalPaise = generations.reduce((total, line) => total + line.netAmountPaise, 0);
  return { currency: "INR", generations, totalGenerationIncomePaise: totalPaise, totalGenerationIncome: rupees(totalPaise) };
}

async function getRootData(req, res, memberId) {
  const root = await resolveRoot(req, memberId);
  if (!root) {
    return res.status(memberId && req.user.role !== "admin" ? 403 : 404).json({ success: false, message: "Genealogy account not found or access denied" });
  }
  return root;
}

exports.getTree = async (req, res) => {
  try {
    const root = await getRootData(req, res, req.params.memberId);
    if (!root || root.statusCode) return root;
    const { descendants } = await getDescendants(root);
    const generations = summarizeGenerations(descendants);
    return res.status(200).json({
      success: true,
      root: makeAccountView(root.account, root.modelName, 0),
      totalGenealogyMembers: descendants.filter((node) => node.modelName === "Member").length,
      totalGenealogyAccounts: descendants.length,
      generationCounts: generations,
      tree: buildTree(root, descendants)
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getDirectReferrals = async (req, res) => {
  try {
    const root = await getRootData(req, res, req.params.memberId);
    if (!root || root.statusCode) return root;
    const { descendants } = await getDescendants(root, 1);
    return res.status(200).json({
      success: true,
      total: descendants.length,
      data: descendants.map((node) => makeAccountView(node.account, node.modelName, node.generation))
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getGenerationCounts = async (req, res) => {
  try {
    const root = await getRootData(req, res, req.params.memberId);
    if (!root || root.statusCode) return root;
    const { descendants } = await getDescendants(root);
    const generations = summarizeGenerations(descendants);
    return res.status(200).json({
      success: true,
      totalGenealogyMembers: descendants.filter((node) => node.modelName === "Member").length,
      totalGenealogyAccounts: descendants.length,
      generations
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getGenerationMembers = async (req, res) => {
  try {
    const generation = Number(req.params.generation);
    if (!Number.isInteger(generation) || generation < 1) {
      return res.status(400).json({ success: false, message: "Generation must be a positive integer" });
    }
    const root = await getRootData(req, res, req.params.memberId);
    if (!root || root.statusCode) return root;
    const { descendants } = await getDescendants(root, generation);
    const data = descendants.filter((node) => node.generation === generation)
      .map((node) => makeAccountView(node.account, node.modelName, node.generation));
    return res.status(200).json({ success: true, generation, total: data.length, data });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getIncome = async (req, res) => {
  try {
    const root = await getRootData(req, res, req.params.memberId);
    if (!root || root.statusCode) return root;
    const transactions = await CommissionTransaction.find(accountQuery(root)).lean();
    return res.status(200).json({ success: true, ...calculateIncome(transactions) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.getCommissionHistory = async (req, res) => {
  try {
    const root = await getRootData(req, res, req.params.memberId);
    if (!root || root.statusCode) return root;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const filter = accountQuery(root);
    const [total, transactions] = await Promise.all([
      CommissionTransaction.countDocuments(filter),
      CommissionTransaction.find(filter).sort({ transactionDate: -1 }).skip((page - 1) * limit).limit(limit).lean()
    ]);
    return res.status(200).json({ success: true, total, page, limit, data: transactions });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};
