import { useEffect, useRef, useState } from "react";
import { apiGet, apiPatch, apiPost } from "../services/api";

const POLL_INTERVAL_MS = 30_000;

function formatDate(value) {
  if (!value) {
    return "Date not specified";
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

export default function NotificationBell({ user, onNavigate }) {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(Boolean(user));
  const [error, setError] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [updatingId, setUpdatingId] = useState("");
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!user) {
      return undefined;
    }

    let active = true;
    let requestPending = false;

    async function refreshNotifications(showLoading = false) {
      if (requestPending) {
        return;
      }
      requestPending = true;
      if (showLoading && active) {
        setLoading(true);
      }

      try {
        const response = await apiGet("/api/notifications");
        if (active) {
          setNotifications(
            Array.isArray(response?.data?.items) ? response.data.items : []
          );
          setUnreadCount(Number(response?.data?.unreadCount) || 0);
          setError("");
        }
      } catch {
        if (active) {
          setError("Notifications could not be loaded. Please try again.");
        }
      } finally {
        requestPending = false;
        if (active && showLoading) {
          setLoading(false);
        }
      }
    }

    refreshNotifications(true);
    const timer = window.setInterval(
      () => refreshNotifications(false),
      POLL_INTERVAL_MS
    );

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user, refreshTrigger]);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function handlePointerDown(event) {
      if (!panelRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  async function handleNotificationClick(notification) {
    setError("");
    setUpdatingId(notification.id);

    try {
      if (!notification.isRead) {
        await apiPatch(
          `/api/notifications/${encodeURIComponent(notification.id)}/read`,
          {}
        );
        setNotifications((current) =>
          current.map((item) =>
            item.id === notification.id ? { ...item, isRead: true } : item
          )
        );
        setUnreadCount((current) => Math.max(0, current - 1));
      }

      const verificationResponse = await apiPost("/api/verifications", {
        lostReportId:
          notification.reportType === "lost"
            ? notification.reportId
            : notification.matchedReportId,
        foundReportId:
          notification.reportType === "found"
            ? notification.reportId
            : notification.matchedReportId,
      });

      setIsOpen(false);
      onNavigate("matches", {
        reportId: notification.reportId,
        matchedReportId: notification.matchedReportId,
        verification: verificationResponse?.data,
      });
    } catch (requestError) {
      setError(
        requestError?.message ||
          "This notification could not be opened. Please try again."
      );
    } finally {
      setUpdatingId("");
    }
  }

  return (
    <div className="notification-wrap" ref={panelRef}>
      <button
        type="button"
        className="notification-bell"
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-expanded={isOpen}
        aria-haspopup="true"
        onClick={() => setIsOpen((open) => !open)}
      >
        <svg
          viewBox="0 0 24 24"
          width="19"
          height="19"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
        {unreadCount > 0 && (
          <span className="notification-badge" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <section
          className="notification-panel"
          aria-label="Notifications"
          aria-live="polite"
        >
          <div className="notification-panel-header">
            <strong>Notifications</strong>
            {unreadCount > 0 && (
              <span>{unreadCount} unread</span>
            )}
          </div>

          {error && (
            <div className="notification-error" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="btn-link"
                onClick={() => setRefreshTrigger((current) => current + 1)}
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <p className="notification-state" role="status">
              Loading notifications...
            </p>
          ) : notifications.length === 0 && !error ? (
            <p className="notification-state">You&apos;re all caught up!</p>
          ) : (
            <div className="notification-list">
              {notifications.map((notification) => (
                <article
                  className={`notification-item ${
                    notification.isRead ? "" : "unread"
                  }`}
                  key={notification.id}
                >
                  <div className="notification-item-copy">
                    <strong>Potential match found</strong>
                    <span>{notification.matchedTitle}</span>
                    <small>
                      {notification.matchedType?.toUpperCase() || "REPORT"} ·{" "}
                      {formatDate(
                        notification.matchedDate || notification.createdAt
                      )}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn-link notification-view-link"
                    onClick={() => handleNotificationClick(notification)}
                    disabled={updatingId === notification.id}
                  >
                    {updatingId === notification.id
                      ? "Opening..."
                      : "Review match"}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
