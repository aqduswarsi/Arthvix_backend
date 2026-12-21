const router = require("express").Router();
const auth = require("../middleware/auth");
const controller = require("../controllers/paymentController");

router.post("/course/order", auth, auth.requireRole("member", "user"), controller.createCourseOrder);
router.post("/course/verify", auth, auth.requireRole("member", "user"), controller.verifyCoursePayment);
router.get("/course/:courseId/access", auth, auth.requireRole("member", "user"), controller.getCourseAccess);

module.exports = router;
