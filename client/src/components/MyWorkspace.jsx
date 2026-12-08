import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { apiGet, apiPost, fetchMyReports } from "../services/api";
import ReportImage from "./ReportImage";
import VerificationModal from "./VerificationModal";

export default function MyWorkspace({
  mode = "mine",
  onOpenReport,
  refreshTrigger = 0,
  initialVerificationPair = null,
  onVerificationOpened,
}) {
  const { user } = useAuth();
  const [manualRefresh, setManualRefresh] = useState(0);
  const [fetchState, setFetchState] = useState({
    key: "",
    payload: null,
    error: "",
  });
  const [verificationDialog, setVerificationDialog] = useState(null);
  const [verificationError, setVerificationError] = useState("");
  const [verificationBusyId, setVerificationBusyId] = useState("");

  const requestKey = user
    ? `${user.uid}:${mode}:${refreshTrigger}:${manualRefresh}`
    : "";

  useEffect(() => {
    if (!user) {
      return undefined;
    }

    let cancelled = false;
    const requestPromise =
      mode === "matches" ? apiGet("/api/matches") : fetchMyReports();

    requestPromise
      .then((res) => {
        if (!cancelled) {
          setFetchState({ key: requestKey, payload: res, error: "" });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFetchState({
            key: requestKey,
            payload: null,
            error:
              err?.message ||
                "Your workspace could not be loaded. Please try again.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, mode, requestKey]);

  const loading = Boolean(user) && fetchState.key !== requestKey;
  const error = fetchState.key === requestKey ? fetchState.error : "";
  const activePayload = fetchState.key === requestKey ? fetchState.payload : null;

  const myReports =
    mode === "mine" && Array.isArray(activePayload?.data)
      ? activePayload.data
      : [];
  const matchGroups = useMemo(
    () =>
      mode === "matches" && Array.isArray(activePayload?.data)
        ? activePayload.data
        : [],
    [mode, activePayload]
  );

  const openVerification = useCallback(
    async (sourceReport, matchedReport) => {
      const lostReport =
        sourceReport.type === "lost" ? sourceReport : matchedReport;
      const foundReport =
        sourceReport.type === "found" ? sourceReport : matchedReport;
      const pairKey = `${lostReport.id}:${foundReport.id}`;
      setVerificationBusyId(pairKey);
      setVerificationError("");
      try {
        const response = await apiPost("/api/verifications", {
          lostReportId: lostReport.id,
          foundReportId: foundReport.id,
        });
        setVerificationDialog({
          verification: response?.data,
          lostReport,
          foundReport,
        });
      } catch (requestError) {
        setVerificationError(
          requestError?.message ||
            "This ownership check could not be opened. Please try again."
        );
      } finally {
        setVerificationBusyId("");
      }
    },
    []
  );

  const initialVerificationGroup = initialVerificationPair
    ? matchGroups.find(
        (group) =>
          group.sourceReport.id === initialVerificationPair.reportId
      )
    : null;
  const initialVerificationMatch = initialVerificationGroup?.matches.find(
    (entry) =>
      entry.matchedReport.id === initialVerificationPair?.matchedReportId
  );

  return (
    <main className="page-container">
      <div className="page-header-row">
        <div>
          <span className="eyebrow-muted">
            {mode === "matches" ? "SAFE OWNERSHIP CHECKS" : "YOUR WORKSPACE"}
          </span>
          <h1 className="page-title">
            {mode === "matches" ? "Potential matches" : "My reports"}
          </h1>
          <p className="page-subtitle">
            {mode === "matches"
              ? "Review possible matches and verify ownership safely."
              : "Your lost and found reports, all in one place."}
          </p>
        </div>

        <div className="page-header-actions">
          <button
            type="button"
            className="btn-pill btn-outline"
            onClick={() => setManualRefresh((n) => n + 1)}
            disabled={loading}
          >
            {loading
              ? "Refreshing..."
              : mode === "matches"
              ? "Refresh matches"
              : "Refresh reports"}
          </button>
          <button
            type="button"
            className="btn-pill btn-dark"
            onClick={() => onOpenReport("lost")}
          >
            + Report Item
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {verificationError && (
        <div className="alert alert-error" role="alert">
          {verificationError}
        </div>
      )}

      {mode === "mine" && (
        <section className="workspace-stack">
          {activePayload && !error && (
            <div className="alert alert-success" role="status">
              You have {myReports.length} report
              {myReports.length === 1 ? "" : "s"} in your workspace.
            </div>
          )}

          {!loading && !error && myReports.length === 0 ? (
            <div className="empty-state-card">
              <h3>You haven&apos;t posted any reports yet</h3>
              <p>
                Post a lost or found item with an optional photo and a public
                description.
              </p>
              <button
                type="button"
                className="btn-pill btn-forest"
                onClick={() => onOpenReport("lost")}
              >
                Create Your First Report
              </button>
            </div>
          ) : (
            <div className="reports-grid">
              {myReports.map((item) => (
                <article key={item.id} className="report-card">
                  <div className="report-card-image-wrap">
                    <ReportImage
                      reportId={item.id}
                      hasImage={item.hasImage}
                      alt={`${item.title || "Reported item"} photo`}
                      className="report-card-image"
                    />
                    <div className="report-card-banner">
                      <span
                        className={`type-badge ${
                          item.type === "lost" ? "badge-lost" : "badge-found"
                        }`}
                      >
                        {item.type?.toUpperCase()}
                      </span>
                      <span className="status-tag">
                        {item.status || "open"}
                      </span>
                    </div>
                  </div>

                  <div className="report-card-body">
                    <h3>{item.title}</h3>
                    <p className="report-desc">
                      {item.description || "No description provided."}
                    </p>
                  </div>
                  <div className="report-card-footer">
                    <div className="report-meta-text">
                      <span>
                        {typeof item.location === "string"
                          ? item.location
                          : item.location?.name || "Location not specified"}
                      </span>
                      <span>
                        {item.eventDate
                          ? new Date(item.eventDate).toLocaleDateString()
                          : "Date not specified"}
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {mode === "matches" && (
        <section className="workspace-stack">
          {!loading && !error && matchGroups.length === 0 ? (
            <div className="empty-state-card">
              <h3>No open reports to match yet</h3>
              <p>
                When your lost or found report has a possible match, you can
                review the item details and start a safe ownership check here.
              </p>
            </div>
          ) : (
            matchGroups.map((group) => (
              <div key={group.sourceReport.id} className="match-group-card">
                <div className="match-group-header">
                  <ReportImage
                    reportId={group.sourceReport.id}
                    hasImage={group.sourceReport.hasImage}
                    alt={`${group.sourceReport.title || "Your item"} photo`}
                    className="match-source-image"
                  />
                  <div>
                    <span
                      className={`type-badge ${
                        group.sourceReport.type === "lost"
                          ? "badge-lost"
                          : "badge-found"
                      }`}
                    >
                      YOUR {group.sourceReport.type?.toUpperCase()} ITEM
                    </span>
                    <h3 style={{ marginTop: "0.4rem" }}>
                      {group.sourceReport.title}
                    </h3>
                  </div>
                  <span className="status-tag">
                    {group.matches.length} potential match
                    {group.matches.length === 1 ? "" : "es"}
                  </span>
                </div>

                {group.matches.length === 0 ? (
                  <p className="muted">
                    No potential matches right now. We&apos;ll show them here
                    when a new report fits.
                  </p>
                ) : (
                  <div className="matches-list">
                    {group.matches.map((m) => {
                      const verificationKey =
                        group.sourceReport.type === "lost"
                          ? `${group.sourceReport.id}:${m.matchedReport.id}`
                          : `${m.matchedReport.id}:${group.sourceReport.id}`;
                      return (
                        <div key={m.matchedReport.id} className="match-row">
                          <ReportImage
                            reportId={m.matchedReport.id}
                            hasImage={m.matchedReport.hasImage}
                            alt={`${m.matchedReport.title || "Potential match"} photo`}
                            className="match-image"
                          />
                          <div>
                            <strong>{m.matchedReport.title}</strong>
                            <p className="muted">
                              Potential match. Verify ownership before
                              arranging a return.
                            </p>
                          </div>
                          <span className="score-badge">Potential match</span>
                          <button
                            type="button"
                            className="btn-pill btn-outline"
                            onClick={() =>
                              openVerification(
                                group.sourceReport,
                                m.matchedReport
                              )
                            }
                            disabled={verificationBusyId === verificationKey}
                          >
                            {verificationBusyId === verificationKey
                              ? "Opening..."
                              : "Safe verification"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </section>
      )}
      {verificationDialog?.verification && (
        <VerificationModal
          initialVerification={verificationDialog.verification}
          lostReport={verificationDialog.lostReport}
          foundReport={verificationDialog.foundReport}
          onClose={() => setVerificationDialog(null)}
        />
      )}
      {!verificationDialog &&
        initialVerificationPair?.verification &&
        initialVerificationGroup &&
        initialVerificationMatch && (
          <VerificationModal
            initialVerification={initialVerificationPair.verification}
            lostReport={
              initialVerificationGroup.sourceReport.type === "lost"
                ? initialVerificationGroup.sourceReport
                : initialVerificationMatch.matchedReport
            }
            foundReport={
              initialVerificationGroup.sourceReport.type === "found"
                ? initialVerificationGroup.sourceReport
                : initialVerificationMatch.matchedReport
            }
            onClose={onVerificationOpened}
          />
        )}
    </main>
  );
}
