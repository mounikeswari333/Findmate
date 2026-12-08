const express = require("express");
const { authenticateFirebaseToken } = require("../middleware/authMiddleware");
const {
  listNotifications,
  markNotificationRead,
} = require("../services/notificationService");

const router = express.Router();

router.use(authenticateFirebaseToken);

router.get("/", async (req, res, next) => {
  try {
    const notifications = await listNotifications(req.user.uid);
    return res.status(200).json({
      success: true,
      data: notifications,
    });
  } catch (error) {
    return next(error);
  }
});

router.patch("/:id/read", async (req, res, next) => {
  try {
    const notification = await markNotificationRead(
      req.params.id,
      req.user.uid
    );
    return res.status(200).json({
      success: true,
      data: notification,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
