const { admin, getDb } = require("../config/firebase");
const { AppError } = require("../middleware/errorMiddleware");

const NOTIFICATIONS_COLLECTION = "notifications";
const NOTIFICATION_LIMIT = 50;

function toIsoTimestamp(value) {
  if (!value) {
    return null;
  }
  if (typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  return typeof value === "string" ? value : null;
}

function sanitizeNotification(notification) {
  return {
    id: notification.id,
    kind: notification.kind,
    reportId: notification.reportId,
    matchedReportId: notification.matchedReportId,
    reportTitle: notification.reportTitle,
    reportType: notification.reportType,
    eventDate: notification.eventDate || null,
    matchedTitle: notification.matchedTitle,
    matchedType: notification.matchedType,
    matchedDate: notification.matchedDate || null,
    isRead: Boolean(notification.isRead),
    createdAt: toIsoTimestamp(notification.createdAt),
    readAt: toIsoTimestamp(notification.readAt),
  };
}

async function listNotifications(ownerUid) {
  const snapshot = await getDb()
    .collection(NOTIFICATIONS_COLLECTION)
    .where("ownerUid", "==", ownerUid)
    .get();

  const notifications = snapshot.docs
    .map((doc) => doc.data())
    .sort((a, b) => {
      const timeA = toIsoTimestamp(a.createdAt) || "";
      const timeB = toIsoTimestamp(b.createdAt) || "";
      return timeB.localeCompare(timeA);
    });

  return {
    unreadCount: notifications.filter((notification) => !notification.isRead)
      .length,
    items: notifications
      .slice(0, NOTIFICATION_LIMIT)
      .map(sanitizeNotification),
  };
}

async function markNotificationRead(notificationId, ownerUid) {
  if (!notificationId || typeof notificationId !== "string") {
    throw new AppError(
      "Notification ID is required.",
      400,
      "INVALID_NOTIFICATION_ID"
    );
  }

  const notificationRef = getDb()
    .collection(NOTIFICATIONS_COLLECTION)
    .doc(notificationId);
  const snapshot = await notificationRef.get();

  if (!snapshot.exists) {
    throw new AppError("Notification not found.", 404, "NOTIFICATION_NOT_FOUND");
  }

  const notification = snapshot.data();
  if (notification.ownerUid !== ownerUid) {
    throw new AppError(
      "Notification not found.",
      404,
      "NOTIFICATION_NOT_FOUND"
    );
  }

  if (!notification.isRead) {
    await notificationRef.update({
      isRead: true,
      readAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  }

  return sanitizeNotification({
    ...notification,
    isRead: true,
    readAt: notification.readAt || new Date(),
  });
}

module.exports = {
  listNotifications,
  markNotificationRead,
};
