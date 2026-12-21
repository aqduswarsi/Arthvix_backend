const mongoose = require("mongoose");

const courseSchema = new mongoose.Schema(
  {
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseCategory",
      required: true
    },

    courseName: {
      type: String,
      required: true,
      trim: true
    },

    banner: {
      type: String,
      default: ""
    },

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active"
    },

    coursePrice: {
      type: Number,
      min: 0,
      default: 0
    },

    entryPackages: {
      type: [String],
      default: ["Full Course", "One Day Workshop"]
    },

    discount: {
      type: Number,
      min: 0,
      max: 100,
      default: 0
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model("Course", courseSchema);
