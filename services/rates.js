const mongoose = require("mongoose");
const { LEVEL_RATES, MAX_LEVEL } = require("./levelPlan");

const Revision = mongoose.model("CommissionRateRevision", new mongoose.Schema({
  _id: Number, rates: [Number], admin: mongoose.Schema.Types.ObjectId
}, { timestamps: true }));

async function currentRates(session = null) {
  const row = await Revision.findOne().sort({ _id: -1 }).session(session).lean();
  return { rates: row?.rates ?? LEVEL_RATES, version: row?._id ?? 0 };
}

async function saveRates(req, res) {
  const { rates, version } = req.body || {};
  if (!Array.isArray(rates) || rates.length !== MAX_LEVEL ||
      rates.some(rate => !Number.isFinite(rate) || rate < 0 || rate > 100 ||
        Math.round(rate * 100) / 100 !== rate) ||
      rates.reduce((sum, rate) => sum + Math.round(rate * 100), 0) > 10000)
    return res.status(400).json({ message: "Enter six percentages with up to two decimals and a total of at most 100%." });
  try {
    if ((await currentRates()).version === version) {
      await Revision.create({ _id: version + 1, rates, admin: req.user._id });
      return res.json({ success: true, rates, version: version + 1 });
    }
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
  res.status(409).json({ message: "Rates changed. Refresh before saving." });
}
module.exports = { currentRates, saveRates };
