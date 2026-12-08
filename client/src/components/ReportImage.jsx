import { useEffect, useState } from "react";
import { apiGetBlob } from "../services/api";

export default function ReportImage({
  reportId,
  hasImage,
  alt,
  className = "",
}) {
  const [imageState, setImageState] = useState({
    reportId: null,
    imageUrl: "",
    failed: false,
  });

  useEffect(() => {
    let active = true;
    let objectUrl = "";

    if (!hasImage || !reportId) {
      return undefined;
    }

    apiGetBlob(`/api/reports/${encodeURIComponent(reportId)}/image`)
      .then((blob) => {
        if (active) {
          objectUrl = URL.createObjectURL(blob);
          setImageState({ reportId, imageUrl: objectUrl, failed: false });
        }
      })
      .catch(() => {
        if (active) {
          setImageState({ reportId, imageUrl: "", failed: true });
        }
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [reportId, hasImage]);

  const imageUrl =
    hasImage && imageState.reportId === reportId ? imageState.imageUrl : "";
  const failed =
    hasImage && imageState.reportId === reportId && imageState.failed;

  if (imageUrl) {
    return <img className={className} src={imageUrl} alt={alt} />;
  }

  return (
    <div
      className={`report-image-placeholder ${className}`}
      role="img"
      aria-label={
        failed ? "Report photo could not be loaded" : "No report photo available"
      }
    >
      <svg
        viewBox="0 0 48 48"
        width="34"
        height="34"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <rect x="6" y="9" width="36" height="30" rx="5" />
        <circle cx="17" cy="19" r="3" />
        <path d="m8 34 10-10 7 7 5-5 10 10" />
      </svg>
      <span>{failed ? "Photo unavailable" : "No photo added"}</span>
    </div>
  );
}
