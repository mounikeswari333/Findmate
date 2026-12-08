import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import { apiGet } from "../services/api";
import ReportImage from "./ReportImage";

const CATEGORY_OPTIONS = [
  "All",
  "Electronics",
  "Wallet",
  "Bag",
  "Keys",
  "Documents",
  "Accessories",
  "Clothing",
  "Other",
];

function formatLocation(location) {
  if (!location) {
    return "Location not specified";
  }
  if (typeof location === "string") {
    return location;
  }
  return [location.name, location.area].filter(Boolean).join(", ") || "Location noted";
}

function formatDate(dateValue) {
  if (!dateValue) {
    return "Recent";
  }
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) {
    return String(dateValue);
  }
  return parsed.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export default function BrowseReports({
  initialQuery = "",
  initialCategory = "All",
  onOpenReport,
  onOpenAuth,
  refreshTrigger = 0,
  initialReportId = null,
  onReportOpened,
}) {
  const { user } = useAuth();
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [appliedSearch, setAppliedSearch] = useState(initialQuery);
  const [reportType, setReportType] = useState("all");
  const [category, setCategory] = useState(initialCategory || "All");
  const [sortBy, setSortBy] = useState("newest");
  const [manualRefresh, setManualRefresh] = useState(0);

  const [fetchState, setFetchState] = useState({
    key: "",
    items: [],
    error: "",
  });
  const [selectedReport, setSelectedReport] = useState(null);
  const [reportOpenError, setReportOpenError] = useState("");

  const requestKey = user
    ? `${user.uid}:${reportType}:${refreshTrigger}:${manualRefresh}`
    : "";

  useEffect(() => {
    if (!user) {
      return undefined;
    }

    let cancelled = false;
    const params = new URLSearchParams({ limit: "50" });
    if (reportType !== "all") {
      params.set("type", reportType);
    }

    apiGet(`/api/reports?${params.toString()}`)
      .then((response) => {
        if (!cancelled) {
          setFetchState({
            key: requestKey,
            items: Array.isArray(response?.data) ? response.data : [],
            error: "",
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setFetchState({
            key: requestKey,
            items: [],
            error: err?.message || "Failed to load community reports.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, reportType, requestKey]);

  useEffect(() => {
    if (!initialReportId) {
      return undefined;
    }

    let cancelled = false;
    apiGet(`/api/reports/${encodeURIComponent(initialReportId)}`)
      .then((response) => {
        if (!cancelled) {
          setReportOpenError("");
          setSelectedReport(response?.data || null);
          if (!response?.data) {
            setReportOpenError("This report is no longer available.");
          }
          onReportOpened?.();
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setReportOpenError(
            err?.message || "This report could not be opened."
          );
          onReportOpened?.();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [initialReportId, onReportOpened]);

  const loading = Boolean(user) && fetchState.key !== requestKey;
  const error = user ? fetchState.error : "";

  const filteredReports = useMemo(() => {
    const reports = user ? fetchState.items : [];
    const term = appliedSearch.trim().toLowerCase();
    const catLower = category.toLowerCase();

    const list = reports.filter((item) => {
      const traits = item.itemTraits || {};
      const categoryText = String(traits.category || "").toLowerCase();
      const searchableCategory =
        `${categoryText} ${item.title || ""} ${item.description || ""}`.toLowerCase();
      const standard = CATEGORY_OPTIONS.slice(1, -1).map((value) =>
        value.toLowerCase()
      );
      const matchesCategory =
        category === "All" ||
        (category === "Other"
          ? !standard.some((value) => categoryText.includes(value))
          : searchableCategory.includes(catLower));
      if (!matchesCategory) {
        return false;
      }

      const searchable = [
        item.title,
        item.description,
        formatLocation(item.location),
        traits.category,
        traits.material,
        ...(traits.colours || []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      return !term || searchable.includes(term);
    });

    return [...list].sort((a, b) => {
      const timeA = new Date(a.createdAt || 0).getTime();
      const timeB = new Date(b.createdAt || 0).getTime();
      return sortBy === "oldest" ? timeA - timeB : timeB - timeA;
    });
  }, [user, fetchState.items, appliedSearch, category, sortBy]);

  function handleSearchSubmit(event) {
    event.preventDefault();
    setAppliedSearch(searchInput);
  }

  return (
    <main className="page-container">
      <div className="page-header-row">
        <div>
          <span className="eyebrow-muted">COMMUNITY NOTICEBOARD</span>
          <h1 className="page-title">Browse reports</h1>
          <p className="page-subtitle">
            Find lost and found items reported by your community.
          </p>
        </div>

        {reportOpenError && (
          <div className="alert alert-error" role="alert">
            {reportOpenError}
          </div>
        )}

        <div className="page-header-actions">
          {user && (
            <button
              type="button"
              className="btn-pill btn-outline"
              onClick={() => setManualRefresh((n) => n + 1)}
              disabled={loading}
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          )}
          <button
            type="button"
            className="btn-pill btn-dark"
            onClick={() => onOpenReport("lost")}
          >
            Create a report
          </button>
        </div>
      </div>

      <section className="filter-panel" aria-label="Search and filter reports">
        <form className="filter-search-row" onSubmit={handleSearchSubmit}>
          <div className="filter-search-field">
            <label htmlFor="browse-search">Search reports</label>
            <div className="input-with-icon">
              <span className="search-leading-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
              </span>
              <input
                id="browse-search"
                type="text"
                placeholder='Try "black backpack" or "Library"'
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
          </div>

          <button type="submit" className="btn-slate filter-submit-btn">
            Search reports
          </button>
        </form>

        <div className="filter-selects-grid">
          <div className="select-field">
            <label htmlFor="filter-type">Report type</label>
            <select
              id="filter-type"
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
            >
              <option value="all">All report types</option>
              <option value="lost">Lost reports</option>
              <option value="found">Found items</option>
            </select>
          </div>

          <div className="select-field">
            <label htmlFor="filter-category">Category</label>
            <select
              id="filter-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === "All" ? "All categories" : opt}
                </option>
              ))}
            </select>
          </div>

          <div className="select-field">
            <label htmlFor="filter-sort">Sort by</label>
            <select
              id="filter-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="newest">Recently posted</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>
        </div>
      </section>

      {!user ? (
        <section className="empty-state-card">
          <h2>Sign in to view live community reports</h2>
          <p>
            Sign in or create an account to browse recent lost and found reports
            from your community.
          </p>
          <button
            type="button"
            className="btn-pill btn-forest"
            onClick={() => onOpenAuth("login")}
          >
            Sign In to Browse
          </button>
        </section>
      ) : (
        <>
          <div className="results-meta">
            <span>
              {loading
                ? "Loading reports..."
                : `${filteredReports.length} matching report${
                    filteredReports.length === 1 ? "" : "s"
                  }`}
            </span>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          {!loading && !error && filteredReports.length === 0 ? (
            <section className="empty-state-card">
              <h3>No matching reports yet</h3>
              <p>
                Try adjusting your filters or post a new lost or found item
                report.
              </p>
              <button
                type="button"
                className="btn-pill btn-dark"
                onClick={() => onOpenReport("lost")}
              >
                + Report Item
              </button>
            </section>
          ) : (
            <div className="reports-grid">
              {filteredReports.map((item) => {
                const isLost = item.type === "lost";
                const traits = item.itemTraits || {};
                return (
                  <article key={item.id} className="report-card">
                    <div className="report-card-image-wrap">
                      <ReportImage
                        reportId={item.id}
                        hasImage={item.hasImage}
                        alt={`${item.title || "Reported item"} photo`}
                        className="report-card-image"
                      />
                      <div className="report-card-banner">
                      <span className={`type-badge ${isLost ? "badge-lost" : "badge-found"}`}>
                        {isLost ? "LOST" : "FOUND"}
                      </span>
                      <span className="status-tag">{item.status || "open"}</span>
                      </div>
                    </div>

                    <div className="report-card-body">
                      <h3>{item.title}</h3>
                      <p className="report-desc">
                        {item.description ||
                          "No additional description provided."}
                      </p>
                      <div className="trait-pills">
                        {traits.category && (
                          <span className="trait-pill">{traits.category}</span>
                        )}
                        {(traits.colours || []).slice(0, 2).map((colour) => (
                          <span className="trait-pill" key={colour}>
                            {colour}
                          </span>
                        ))}
                        {traits.material && (
                          <span className="trait-pill">{traits.material}</span>
                        )}
                      </div>
                    </div>

                    <div className="report-card-footer">
                      <div className="report-meta-text">
                        <span>{formatLocation(item.location)}</span>
                        <span>{formatDate(item.eventDate || item.createdAt)}</span>
                      </div>
                      <button
                        type="button"
                        className="btn-link"
                        onClick={() => setSelectedReport(item)}
                      >
                        Details &rarr;
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {selectedReport && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Report details"
          onClick={() => setSelectedReport(null)}
        >
          <div
            className="modal-card report-detail-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <ReportImage
              reportId={selectedReport.id}
              hasImage={selectedReport.hasImage}
              alt={`${selectedReport.title || "Reported item"} photo`}
              className="report-detail-image"
            />
            <div className="modal-header">
              <div>
                <span
                  className={`type-badge ${
                    selectedReport.type === "lost" ? "badge-lost" : "badge-found"
                  }`}
                >
                  {selectedReport.type?.toUpperCase()}
                </span>
                <h2 style={{ marginTop: "0.5rem" }}>{selectedReport.title}</h2>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Close details"
                onClick={() => setSelectedReport(null)}
              >
                &times;
              </button>
            </div>

            <div className="modal-body-stack">
              {selectedReport.description && (
                <p>{selectedReport.description}</p>
              )}

              <div className="detail-grid">
                <div className="detail-box">
                  <span className="meta-label">Location</span>
                  <span>{formatLocation(selectedReport.location)}</span>
                </div>
                <div className="detail-box">
                  <span className="meta-label">Date</span>
                  <span>{formatDate(selectedReport.eventDate || selectedReport.createdAt)}</span>
                </div>
              </div>

              {selectedReport.itemTraits && (
                <div className="trait-pills" aria-label="Item details">
                  {selectedReport.itemTraits.category && (
                    <span className="trait-pill">
                      {selectedReport.itemTraits.category}
                    </span>
                  )}
                  {(selectedReport.itemTraits.colours || []).map((colour) => (
                    <span className="trait-pill" key={colour}>
                      {colour}
                    </span>
                  ))}
                  {selectedReport.itemTraits.material && (
                    <span className="trait-pill">
                      {selectedReport.itemTraits.material}
                    </span>
                  )}
                </div>
              )}

              {selectedReport.type === "found" && (
                <div className="alert alert-info">
                  Contact details stay private until ownership is verified and
                  both people agree to share them.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
