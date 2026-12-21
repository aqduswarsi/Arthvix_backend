const router = require("express").Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/paymentController");

router.post("/course/order", auth, auth.requireRole("member", "user"), controller.createCourseOrder);
router.post("/course/verify", auth, auth.requireRole("member", "user"), controller.verifyCoursePayment);
router.get("/course/:courseId/access", auth, auth.requireRole("member", "user"), controller.getCourseAccess);
router.post("/course/refund", auth, auth.requireRole("admin"), controller.initiateCourseRefund);
router.post("/razorpay/webhook", controller.handleRazorpayWebhook);

module.exports = router;
