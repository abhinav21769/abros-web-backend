const express = require("express");
const activityController = require("../controller/activity.controller");
const { requireAdmin } = require("../middleware/auth.middleware");

const router = express.Router();

// Reading only: the history has no route that changes or removes an entry.
router.use(requireAdmin);
router.get("/", activityController.getActivityList);
router.get("/:id", activityController.getActivityById);

module.exports = router;
