const router = require("express").Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/genealogyController");

router.use(auth, auth.requireRole("member", "user", "admin"));

router.get("/me/tree", controller.getTree);
router.get("/me/direct", controller.getDirectReferrals);
router.get("/me/generations", controller.getGenerationCounts);
router.get("/me/generations/:generation", controller.getGenerationMembers);
router.get("/me/income", controller.getIncome);
router.get("/me/transactions", controller.getCommissionHistory);

router.get("/members/:memberId", auth.requireRole("admin"), controller.getTree);
router.get("/members/:memberId/direct", auth.requireRole("admin"), controller.getDirectReferrals);
router.get("/members/:memberId/generations", auth.requireRole("admin"), controller.getGenerationCounts);
router.get("/members/:memberId/generations/:generation", auth.requireRole("admin"), controller.getGenerationMembers);
router.get("/members/:memberId/income", auth.requireRole("admin"), controller.getIncome);
router.get("/members/:memberId/transactions", auth.requireRole("admin"), controller.getCommissionHistory);

module.exports = router;
