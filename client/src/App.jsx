import { useCallback, useState } from "react";
import AuthForm from "./components/AuthForm.jsx";
import BrowseReports from "./components/BrowseReports.jsx";
import HomePage from "./components/HomePage.jsx";
import MyWorkspace from "./components/MyWorkspace.jsx";
import Navbar from "./components/Navbar.jsx";
import ReportModal from "./components/ReportModal.jsx";
import { useAuth } from "./hooks/useAuth";
import "./App.css";

function App() {
  const { user, loading } = useAuth();
  const [activePage, setActivePage] = useState("home");
  const [browseFilter, setBrowseFilter] = useState({
    query: "",
    category: "All",
  });
  const [authModalMode, setAuthModalMode] = useState(null);
  const [pendingAction, setPendingAction] = useState(null);
  const [reportModalType, setReportModalType] = useState(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [notificationReportId, setNotificationReportId] = useState(null);
  const [initialVerificationPair, setInitialVerificationPair] = useState(null);

  function handleNavigate(page, destination = null) {
    if ((page === "mine" || page === "matches") && !user) {
      setPendingAction({ type: "navigate", page });
      setAuthModalMode("login");
      return;
    }
    if (page === "browse" && typeof destination === "string") {
      setNotificationReportId(destination);
    }
    if (
      page === "matches" &&
      destination &&
      typeof destination === "object"
    ) {
      setInitialVerificationPair(destination);
    }
    setActivePage(page);
  }

  const clearNotificationReportId = useCallback(() => {
    setNotificationReportId(null);
  }, []);
  const clearInitialVerificationPair = useCallback(() => {
    setInitialVerificationPair(null);
  }, []);

  function handleSearchBrowse({ query, category }) {
    setBrowseFilter({ query: query || "", category: category || "All" });
    setActivePage("browse");
  }

  function handleOpenReport(type = "lost") {
    if (!user) {
      setPendingAction({ type: "report", reportType: type });
      setAuthModalMode("login");
      return;
    }
    setReportModalType(type);
  }

  function handleAuthSuccess() {
    setAuthModalMode(null);
    if (pendingAction?.type === "report") {
      setReportModalType(pendingAction.reportType);
    } else if (pendingAction?.type === "navigate") {
      setActivePage(pendingAction.page);
    }
    setPendingAction(null);
  }

  function handleReportCreated() {
    setRefreshTrigger((prev) => prev + 1);
  }

  if (loading) {
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <div className="spinner" aria-hidden="true" />
        <p>Loading FindMate AI...</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Navbar
        activePage={activePage}
        onNavigate={handleNavigate}
        onOpenReport={handleOpenReport}
        onOpenAuth={(mode) => setAuthModalMode(mode)}
      />

      {activePage === "home" && (
        <HomePage
          onSearchBrowse={handleSearchBrowse}
          onOpenReport={handleOpenReport}
        />
      )}

      {activePage === "browse" && (
        <BrowseReports
          key={`${browseFilter.query}::${browseFilter.category}`}
          initialQuery={browseFilter.query}
          initialCategory={browseFilter.category}
          onOpenReport={handleOpenReport}
          onOpenAuth={(mode) => setAuthModalMode(mode)}
          refreshTrigger={refreshTrigger}
          initialReportId={notificationReportId}
          onReportOpened={clearNotificationReportId}
        />
      )}

      {(activePage === "mine" || activePage === "matches") && user && (
        <MyWorkspace
          mode={activePage}
          onOpenReport={handleOpenReport}
          refreshTrigger={refreshTrigger}
          initialVerificationPair={initialVerificationPair}
          onVerificationOpened={clearInitialVerificationPair}
        />
      )}

      <footer className="site-footer">
        <div className="site-footer-inner">
          <span>FindMate AI · Community Lost &amp; Found</span>
          <span>Potential matches · Safe ownership checks</span>
        </div>
      </footer>

      {authModalMode && (
        <AuthForm
          initialMode={authModalMode}
          onClose={() => {
            setAuthModalMode(null);
            setPendingAction(null);
          }}
          onSuccess={handleAuthSuccess}
        />
      )}

      {reportModalType && user && (
        <ReportModal
          initialType={reportModalType}
          onClose={() => setReportModalType(null)}
          onCreated={handleReportCreated}
        />
      )}
    </div>
  );
}

export default App;
