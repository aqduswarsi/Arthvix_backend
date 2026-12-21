
const router = require("express").Router();

const c = require("../controllers/lectureController");
const auth = require("../middleware/auth");

// PUBLIC GET APIs
router.get("/", auth.optional, c.getAllLectures);
router.get("/course/:courseId", auth.optional, c.getLecturesByCourse);
router.get("/:id", auth.optional, c.getLectureById);

// ADMIN APIs
router.post(
  "/",
  auth,
  auth.requireRole("admin"),
  c.addLecture
);

router.put(
  "/:id",
  auth,
  auth.requireRole("admin"),
  c.updateLecture
);

router.delete(
  "/:id",
  auth,
  auth.requireRole("admin"),
  c.deleteLecture
);

module.exports = router;
