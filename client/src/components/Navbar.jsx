import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../hooks/useAuth";
import NotificationBell from "./NotificationBell";

export default function Navbar({
  activePage,
  onNavigate,
  onOpenReport,
  onOpenAuth,
}) {
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const cancelSignOutRef = useRef(null);

  useEffect(() => {
    if (!confirmingSignOut) {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cancelSignOutRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !signingOut) {
        setConfirmingSignOut(false);
        setLogoutError("");
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [confirmingSignOut, signingOut]);

  async function handleLogout() {
    setLogoutError("");
    setSigningOut(true);
    try {
      await logout();
      setConfirmingSignOut(false);
      onNavigate("home");
    } catch (error) {
      setLogoutError(error?.message || "Unable to sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="site-nav">
      <div className="site-nav-inner">
        <button
          type="button"
          className="brand-link"
          onClick={() => onNavigate("home")}
        >
          <span className="brand-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
              <circle cx="12" cy="11" r="2.2" />
            </svg>
          </span>
          <span className="brand-name">FindMate</span>
        </button>

        <nav className="nav-links" aria-label="Main navigation">
          <button
            type="button"
            className={`nav-item ${activePage === "home" ? "active" : ""}`}
            onClick={() => onNavigate("home")}
          >
            Home
          </button>
          <button
            type="button"
            className={`nav-item ${activePage === "browse" ? "active" : ""}`}
            onClick={() => onNavigate("browse")}
          >
            Browse
          </button>
          {user && (
            <>
              <button
                type="button"
                className={`nav-item ${activePage === "mine" ? "active" : ""}`}
                onClick={() => onNavigate("mine")}
              >
                My Reports
              </button>
              <button
                type="button"
                className={`nav-item ${activePage === "matches" ? "active" : ""}`}
                onClick={() => onNavigate("matches")}
              >
                Matches
              </button>
            </>
          )}
        </nav>

        <div className="nav-actions">
          <button
            type="button"
            className="btn-pill btn-outline"
            onClick={() => onNavigate("browse")}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <span>Search</span>
          </button>

          <button
            type="button"
            className="btn-pill btn-dark"
            onClick={() => onOpenReport("lost")}
          >
            <span>+ Report Item</span>
          </button>

          {user ? (
            <div className="nav-user-group">
              <NotificationBell
                key={user.uid}
                user={user}
                onNavigate={onNavigate}
              />
              <span className="nav-user-email" title={user.email || ""}>
                <span className="online-dot" aria-hidden="true" />
                {user.email}
              </span>
              <button
                type="button"
                className="btn-text"
                onClick={() => setConfirmingSignOut(true)}
                disabled={signingOut}
              >
                Sign Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn-text"
              onClick={() => onOpenAuth("login")}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                <polyline points="10 17 15 12 10 7" />
                <line x1="15" y1="12" x2="3" y2="12" />
              </svg>
              <span>Sign In</span>
            </button>
          )}
        </div>
      </div>

      {confirmingSignOut &&
        createPortal(
          <div
            className="modal-backdrop signout-backdrop"
            role="presentation"
            onClick={() => {
              if (!signingOut) {
                setConfirmingSignOut(false);
                setLogoutError("");
              }
            }}
          >
            <section
              className="modal-card signout-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="signout-title"
              aria-describedby="signout-message"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="signout-modal-icon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="26"
                  height="26"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M10 17l5-5-5-5M15 12H3" />
                  <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" />
                </svg>
              </div>
              <div className="signout-modal-copy">
                <span className="eyebrow-muted">FINDMATE ACCOUNT</span>
                <h2 id="signout-title">Leaving FindMate?</h2>
                <p id="signout-message">
                  Are you sure you want to sign out?
                </p>
              </div>
              {logoutError && (
                <div className="alert alert-error" role="alert">
                  {logoutError}
                </div>
              )}
              <div className="modal-footer-actions">
                <button
                  ref={cancelSignOutRef}
                  type="button"
                  className="btn-pill btn-outline"
                  onClick={() => {
                    setConfirmingSignOut(false);
                    setLogoutError("");
                  }}
                  disabled={signingOut}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-pill btn-forest"
                  onClick={handleLogout}
                  disabled={signingOut}
                >
                  {signingOut ? "Signing out..." : "Yes, Sign Out"}
                </button>
              </div>
            </section>
          </div>,
          document.body
        )}
    </header>
  );
}
