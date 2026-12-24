// Position 1 is the buyer's direct sponsor. Keep the ledger's generation field
// and the existing API keys for compatibility with historical transactions.
const LEVEL_RATES = Object.freeze([10, 4, 2.5, 1.5, 1.2, 0.8]);
const MAX_LEVEL = LEVEL_RATES.length;

function calculateLevelCommissions(eligibleAmount, chain) {
  return chain.slice(0, MAX_LEVEL).map((sponsor, index) => {
    const percentage = LEVEL_RATES[index];
    return {
      generation: index + 1,
      percentage,
      eligiblePurchaseAmount: eligibleAmount,
      commissionAmount: Math.round(eligibleAmount * percentage / 100),
      sponsor
    };
  });
}

module.exports = { LEVEL_RATES, MAX_LEVEL, calculateLevelCommissions };
