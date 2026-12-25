
const router = require("express").Router();

const auth = require("../middleware/auth");
const controller = require("../controllers/genealogyController");

// All genealogy routes require authentication.
router.use(
  auth,
  auth.requireRole("member", "user", "admin")
);

// ========================================
// MEMBER / USER DASHBOARD
// ========================================

const wallet = require("../controllers/walletController");
const memberOnly = auth.requireRole("member");
const adminOnly = auth.requireRole("admin");
router.get("/me/wallet", memberOnly, wallet.read);
router.post("/me/withdrawals", memberOnly, wallet.request);
router.get("/admin/withdrawals", adminOnly, wallet.list);
router.get("/admin/withdrawals/:id/bank", adminOnly, wallet.bank);
router.post("/admin/withdrawals/:id", adminOnly, wallet.review);
router.put("/admin/rates", adminOnly, require("../services/rates").saveRates);

router.use("/me", require("../services/membership").requirePurchase);

router.get("/me/tree", controller.getTree);
router.get("/me/direct", controller.getDirectReferrals);
router.get("/me/generations", controller.getGenerationCounts);
router.get(
  "/me/generations/:generation",
  controller.getGenerationMembers
);
router.get("/me/income", controller.getIncome);
router.get("/me/transactions", controller.getCommissionHistory);

// ========================================
// GLOBAL ADMIN GENEALOGY
// ADMIN ONLY
// ========================================

router.get("/admin/payouts", auth.requireRole("admin"), controller.getPayoutEligibility);

router.get(
  "/admin/tree",
  auth.requireRole("admin"),
  controller.getAdminTree
);

router.get(
  "/admin/overview",
  auth.requireRole("admin"),
  controller.getAdminOverview
);

router.get(
  "/admin/members",
  auth.requireRole("admin"),
  controller.getAdminMembers
);

router.get(
  "/admin/income",
  auth.requireRole("admin"),
  controller.getAdminIncome
);

router.get(
  "/admin/transactions",
  auth.requireRole("admin"),
  controller.getAdminTransactions
);

// ========================================
// ADMIN: INDIVIDUAL MEMBER GENEALOGY
// ========================================

router.get(
  "/members/:memberId",
  auth.requireRole("admin"),
  controller.getTree
);

router.get(
  "/members/:memberId/direct",
  auth.requireRole("admin"),
  controller.getDirectReferrals
);

router.get(
  "/members/:memberId/generations",
  auth.requireRole("admin"),
  controller.getGenerationCounts
);

router.get(
  "/members/:memberId/generations/:generation",
  auth.requireRole("admin"),
  controller.getGenerationMembers
);

router.get(
  "/members/:memberId/income",
  auth.requireRole("admin"),
  controller.getIncome
);

router.get(
  "/members/:memberId/transactions",
  auth.requireRole("admin"),
  controller.getCommissionHistory
);

module.exports = router;
