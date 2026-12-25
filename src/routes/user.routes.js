const express = require("express");
const userController = require("../controller/user.controller");
const { requireAdmin } = require("../middleware/auth.middleware");

const router = express.Router();

// Admin only from end to end: a viewer cannot even see who else has an account.
router.use(requireAdmin);
router.get("/", userController.listUsers);
router.post("/", userController.createUser);
router.patch("/:id", userController.updateUser);
router.delete("/:id", userController.deleteUser);

module.exports = router;
