import { useEffect, useMemo, useState } from "react";
import { apiPost } from "../services/api";
import ReportImage from "./ReportImage";

const MAX_CLIENT_IMAGE_BYTES = 10 * 1024 * 1024;

export default function ReportModal({
  initialType = "lost",
  onClose,
  onCreated,
}) {
  const [reportType, setReportType] = useState(initialType);
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [description, setDescription] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [createdReport, setCreatedReport] = useState(null);

  const previewUrl = useMemo(() => {
    return imageFile ? URL.createObjectURL(imageFile) : "";
  }, [imageFile]);

  useEffect(() => {
    if (!previewUrl) {
      return undefined;
    }
    return () => {
      URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function handleFileChange(event) {
    setError("");
    const file = event.target.files?.[0] || null;
    if (!file) {
      setImageFile(null);
      return;
    }

    if (file.size > MAX_CLIENT_IMAGE_BYTES) {
      setImageFile(null);
      setError("Selected image exceeds the 10 MB upload limit.");
      return;
    }

    setImageFile(file);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError("");

    if (!imageFile && !title.trim() && !description.trim()) {
      setError("Please upload an item photo or enter a title/description.");
      return;
    }

    const formData = new FormData();
    if (imageFile) {
      formData.append("image", imageFile);
    }
    if (title.trim()) {
      formData.append("title", title.trim());
    }
    if (location.trim()) {
      formData.append("location", location.trim());
    }
    if (eventDate) {
      formData.append("eventDate", eventDate);
    }
    if (description.trim()) {
      formData.append("description", description.trim());
    }
    setSubmitting(true);
    try {
      const endpoint =
        reportType === "found" ? "/api/reports/found" : "/api/reports/lost";
      const response = await apiPost(endpoint, formData);
      setCreatedReport(response?.data || response);
      if (onCreated) {
        onCreated(response?.data || response);
      }
    } catch (err) {
      setError(err?.message || "Failed to submit report.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Create lost or found report"
      onClick={onClose}
    >
      <div className="modal-card modal-card-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <span className="eyebrow-muted">FINDMATE REPORT</span>
            <h2>Post a lost or found item</h2>
          </div>
          <button
            type="button"
            className="modal-close"
            aria-label="Close modal"
            onClick={onClose}
          >
            &times;
          </button>
        </div>

        {createdReport ? (
          <div className="modal-body-stack">
            <div className="alert alert-success" role="status">
              <strong>Your report is live.</strong> Community members can now
              review it and contact you through safe verification.
            </div>

            <ReportImage
              reportId={createdReport.id}
              hasImage={createdReport.hasImage}
              alt={`${createdReport.title || "Reported item"} photo`}
              className="report-success-image"
            />

            {createdReport.visionAnalysisError && (
              <div className="alert alert-warning" role="status">
                <strong>Your report was saved.</strong> AI matching is
                temporarily unavailable, but your report is still visible.
              </div>
            )}

            {createdReport.imageStorageError && (
              <div className="alert alert-warning" role="status">
                {createdReport.imageStorageError}
              </div>
            )}

            <div className="modal-footer-actions">
              <button type="button" className="btn-pill btn-forest" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="modal-form" onSubmit={handleSubmit}>
            <div className="segmented-tabs" role="tablist" aria-label="Report type">
              <button
                type="button"
                role="tab"
                aria-selected={reportType === "lost"}
                className={`tab-btn ${reportType === "lost" ? "active" : ""}`}
                onClick={() => setReportType("lost")}
              >
                I Lost an Item
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={reportType === "found"}
                className={`tab-btn ${reportType === "found" ? "active" : ""}`}
                onClick={() => setReportType("found")}
              >
                I Found an Item
              </button>
            </div>

            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}

            <div className="form-grid-two">
              <div className="field">
                <label htmlFor="report-title">Item title</label>
                <input
                  id="report-title"
                  type="text"
                  placeholder="e.g. Black Leather Wallet"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={submitting}
                />
              </div>

              <div className="field">
                <label htmlFor="report-date">Date {reportType === "lost" ? "lost" : "found"}</label>
                <input
                  id="report-date"
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="report-location">Landmark or area</label>
              <input
                id="report-location"
                type="text"
                placeholder="e.g. Central Library 2nd Floor"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="field">
              <label htmlFor="report-image">
                Item photograph <span className="label-hint">(JPEG, PNG, WEBP, GIF, HEIC up to 10 MB)</span>
              </label>
              <input
                id="report-image"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/gif"
                onChange={handleFileChange}
                disabled={submitting}
              />
              {previewUrl && (
                <div className="upload-preview-row">
                  <img
                    src={previewUrl}
                    alt="Selected item preview"
                    className="upload-preview-thumb"
                  />
                  <div className="upload-preview-meta">
                    <strong>{imageFile?.name}</strong>
                    <span>{Math.round((imageFile?.size || 0) / 1024)} KB</span>
                  </div>
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="report-description">Public description</label>
              <textarea
                id="report-description"
                rows="3"
                placeholder="Helpful context about where or how it was lost/found..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="modal-footer-actions">
              <button
                type="button"
                className="btn-pill btn-outline"
                onClick={onClose}
                disabled={submitting}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn-pill btn-forest"
                disabled={submitting}
              >
                {submitting ? "Analyzing & Saving..." : "Submit Report"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
