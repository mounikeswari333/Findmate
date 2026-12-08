const { createHash } = require("crypto");
const { admin, getDb, getStorageBucket } = require("../config/firebase");
const {
  analyzeItemImage,
  validateImageInput,
  VisionAgentError,
} = require("../agents/visionAgent");
const { AppError } = require("../middleware/errorMiddleware");

const REPORTS_COLLECTION = "reports";
const NOTIFICATIONS_COLLECTION = "notifications";
const MATCH_NOTIFICATION_MIN_SCORE = 15;
const MAX_MATCH_NOTIFICATIONS_PER_REPORT = 5;

const VALID_REPORT_TYPES = new Set(["lost", "found"]);
const VALID_REPORT_STATUSES = new Set(["open", "matched", "resolved"]);

/**
 * Safely parses JSON strings passed inside multipart/form-data fields.
 *
 * @param {unknown} value
 * @returns {unknown}
 */
function parseMaybeJson(value) {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

/**
 * Normalizes Firestore Timestamp values to ISO strings for JSON responses.
 *
 * @param {unknown} value
 * @returns {string|null}
 */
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
  if (typeof value === "string") {
    return value;
  }
  return null;
}

/**
 * Strips sensitive fields unless the viewer is the report owner.
 *
 * @param {Record<string, unknown>} report
 * @param {string|null} viewerUid
 * @returns {Record<string, unknown>}
 */
function sanitizeReportForViewer(report, viewerUid) {
  const isOwner = Boolean(viewerUid && report.reporterId === viewerUid);
  const analysis =
    report.visionAnalysis && typeof report.visionAnalysis === "object"
      ? report.visionAnalysis
      : {};
  const visibleColours = [
    analysis.colours?.primary,
    ...(Array.isArray(analysis.colours?.secondary)
      ? analysis.colours.secondary
      : []),
  ]
    .filter((colour) => typeof colour === "string" && colour.trim())
    .slice(0, 3);

  const sanitized = {
    id: report.id,
    type: report.type,
    status: report.status,
    title: report.title,
    description: report.description || null,
    location: report.location || null,
    eventDate: report.eventDate || null,
    hasImage: Boolean(report.hasImage),
    itemTraits: {
      category:
        typeof analysis.itemCategory === "string"
          ? analysis.itemCategory
          : null,
      colours: visibleColours,
      material:
        typeof analysis.material === "string" ? analysis.material : null,
    },
    isOwner,
    createdAt: toIsoTimestamp(report.createdAt),
    updatedAt: toIsoTimestamp(report.updatedAt),
  };

  if (isOwner) {
    sanitized.reporterId = report.reporterId;
    sanitized.reporterEmail = report.reporterEmail || null;
    sanitized.visionAnalysisError = report.visionAnalysisError || null;
    sanitized.imageStorageError = report.imageStorageError || null;
  }

  return sanitized;
}

/**
 * Creates a lost or found report and notifies owners of likely opposite-type matches.
 *
 * @param {{
 *   type: "lost" | "found",
 *   user: { uid: string, email?: string|null },
 *   payload: Record<string, unknown>,
 *   file?: { buffer: Buffer, mimetype: string, size?: number, originalname?: string } | null
 * }} params
 */
async function createReport({ type, user, payload = {}, file = null }) {
  if (!VALID_REPORT_TYPES.has(type)) {
    throw new AppError(
      `Invalid report type "${type}". Must be "lost" or "found".`,
      400,
      "INVALID_REPORT_TYPE"
    );
  }

  if (!user?.uid) {
    throw new AppError("Authenticated user is required.", 401, "UNAUTHORIZED");
  }

  const titleInput =
    typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim()
      : null;
  const descriptionInput =
    typeof payload.description === "string" && payload.description.trim()
      ? payload.description.trim()
      : null;
  const locationInput = parseMaybeJson(payload.location) || null;
  const eventDateInput =
    typeof payload.eventDate === "string" && payload.eventDate.trim()
      ? payload.eventDate.trim()
      : null;

  if (!file && !titleInput && !descriptionInput) {
    throw new AppError(
      "Provide either an item photograph or a title/description for the report.",
      400,
      "EMPTY_REPORT_SUBMISSION"
    );
  }

  let visionAnalysis = null;
  let visionAnalysisError = null;
  let normalizedMimeType = null;
  let validatedImage = null;
  if (file) {
    validatedImage = validateImageInput(file.buffer, file.mimetype);
    normalizedMimeType = validatedImage.normalizedMimeType;
    try {
      visionAnalysis = await analyzeItemImage(
        validatedImage.buffer,
        normalizedMimeType
      );
    } catch (error) {
      if (!(error instanceof VisionAgentError)) {
        throw error;
      }

      visionAnalysisError = error.message;
      console.warn(
        "[ReportService] Report saved without vision analysis:",
        error.code,
        error.message
      );
    }
  }

  const db = getDb();
  const reportRef = db.collection(REPORTS_COLLECTION).doc();
  let imageObjectName = null;
  let imageStorageError = null;
  if (validatedImage) {
    imageObjectName = `report-images/${reportRef.id}`;
    try {
      await getStorageBucket()
        .file(imageObjectName)
        .save(validatedImage.buffer, {
          resumable: false,
          metadata: {
            contentType: normalizedMimeType,
            cacheControl: "private, max-age=300",
          },
        });
    } catch (error) {
      console.error(
        "[ReportService] Could not store report image:",
        error?.code || "unknown",
        error?.message || "Storage write failed."
      );
      imageObjectName = null;
      imageStorageError =
        "Your report was saved, but its photo could not be stored for display. Please try again later.";
    }
  }

  const derivedTitle =
    titleInput ||
    visionAnalysis?.itemName ||
    visionAnalysis?.itemCategory ||
    `${type === "lost" ? "Lost" : "Found"} Item`;

  const now = admin.firestore.FieldValue.serverTimestamp();

  const reportDoc = {
    id: reportRef.id,
    type,
    status: "open",
    reporterId: user.uid,
    reporterEmail: user.email || null,
    title: derivedTitle,
    description: descriptionInput,
    location: locationInput,
    eventDate: eventDateInput,
    hasImage: Boolean(imageObjectName),
    imageMeta: imageObjectName
      ? {
          mimeType: normalizedMimeType,
          sizeBytes: file.size ?? file.buffer.length,
        }
      : null,
    imageObjectName,
    imageStorageError,
    visionAnalysis,
    visionAnalysisError,
    createdAt: now,
    updatedAt: now,
  };

  try {
    const notificationDocs = await findPotentialMatchNotifications(
      { ...reportDoc, id: reportRef.id },
      user.uid,
      db
    );
    const notificationRefs = notificationDocs.map((notification) =>
      db.collection(NOTIFICATIONS_COLLECTION).doc(notification.id)
    );
    await db.runTransaction(async (transaction) => {
      const existingNotifications = await Promise.all(
        notificationRefs.map((notificationRef) =>
          transaction.get(notificationRef)
        )
      );

      transaction.set(reportRef, reportDoc);
      notificationDocs.forEach((notification, index) => {
        if (!existingNotifications[index].exists) {
          transaction.set(notificationRefs[index], notification);
        }
      });
    });
  } catch (error) {
    if (imageObjectName) {
      try {
        await getStorageBucket()
          .file(imageObjectName)
          .delete({ ignoreNotFound: true });
      } catch (cleanupError) {
        console.warn(
          "[ReportService] Could not clean up an unused report image:",
          cleanupError?.code || "unknown"
        );
      }
    }
    throw error;
  }

  const savedSnap = await reportRef.get();
  const savedData = savedSnap.data() || reportDoc;
  return sanitizeReportForViewer(savedData, user.uid);
}

/**
 * Returns a private image buffer for a signed-in report viewer.
 *
 * @param {string} reportId
 * @returns {Promise<{ buffer: Buffer, mimeType: string }>}
 */
async function getReportImage(reportId) {
  if (!reportId || typeof reportId !== "string") {
    throw new AppError("Report ID is required.", 400, "INVALID_REPORT_ID");
  }

  const db = getDb();
  const snapshot = await db.collection(REPORTS_COLLECTION).doc(reportId).get();
  if (!snapshot.exists) {
    throw new AppError("Report not found.", 404, "REPORT_NOT_FOUND");
  }

  const report = snapshot.data();
  if (!report.imageObjectName || !report.imageMeta?.mimeType) {
    throw new AppError("This report does not have a saved photo.", 404, "IMAGE_NOT_FOUND");
  }

  try {
    const [buffer] = await getStorageBucket()
      .file(report.imageObjectName)
      .download();
    return { buffer, mimeType: report.imageMeta.mimeType };
  } catch (error) {
    console.error(
      "[ReportService] Could not load report image:",
      error?.code || "unknown",
      error?.message || "Storage read failed."
    );
    throw new AppError(
      "This report photo is temporarily unavailable.",
      503,
      "REPORT_IMAGE_UNAVAILABLE"
    );
  }
}

function createMatchNotificationId(ownerUid, reportId, matchedReportId) {
  const reportIds = [reportId, matchedReportId].sort();
  return createHash("sha256")
    .update(`${ownerUid}:${reportIds[0]}:${reportIds[1]}`)
    .digest("hex");
}

async function findPotentialMatchNotifications(report, reporterUid, db = getDb()) {
  const targetType = report.type === "lost" ? "found" : "lost";
  const snapshot = await db
    .collection(REPORTS_COLLECTION)
    .where("type", "==", targetType)
    .where("status", "==", "open")
    .get();

  const rankedMatches = snapshot.docs
    .map((doc) => ({ ...doc.data(), id: doc.id }))
    .filter((candidate) => candidate.reporterId !== reporterUid)
    .map((candidate) => ({
      candidate,
      score: scoreReportMatch(report, candidate).score,
    }))
    .filter((match) => match.score >= MATCH_NOTIFICATION_MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_MATCH_NOTIFICATIONS_PER_REPORT);

  const notifications = new Map();
  for (const { candidate } of rankedMatches) {
    const matchedReportId = candidate.id;
    const recipients = [
      {
        ownerUid: candidate.reporterId,
        report: candidate,
        matchedReport: report,
      },
      {
        ownerUid: reporterUid,
        report,
        matchedReport: candidate,
      },
    ];

    for (const recipient of recipients) {
      if (!recipient.ownerUid || !recipient.report.id || !matchedReportId) {
        continue;
      }
      const id = createMatchNotificationId(
        recipient.ownerUid,
        recipient.report.id,
        recipient.matchedReport.id
      );
      notifications.set(id, {
        id,
        ownerUid: recipient.ownerUid,
        kind: "potential-match",
        reportId: recipient.report.id,
        matchedReportId: recipient.matchedReport.id,
        reportTitle: recipient.report.title || "Your report",
        reportType: recipient.report.type,
        eventDate: recipient.report.eventDate || null,
        matchedTitle: recipient.matchedReport.title || "A community report",
        matchedType: recipient.matchedReport.type,
        matchedDate: recipient.matchedReport.eventDate || null,
        isRead: false,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
  }

  return [...notifications.values()];
}

/**
 * Lists public reports with optional filtering by type and status.
 *
 * @param {{ type?: string, status?: string, limit?: number, viewerUid?: string|null }} options
 */
async function listReports({ type, status, limit = 25, viewerUid = null } = {}) {
  const db = getDb();
  let query = db.collection(REPORTS_COLLECTION);

  if (type) {
    if (!VALID_REPORT_TYPES.has(type)) {
      throw new AppError(
        `Invalid type filter "${type}".`,
        400,
        "INVALID_FILTER"
      );
    }
    query = query.where("type", "==", type);
  }

  if (status) {
    if (!VALID_REPORT_STATUSES.has(status)) {
      throw new AppError(
        `Invalid status filter "${status}".`,
        400,
        "INVALID_FILTER"
      );
    }
    query = query.where("status", "==", status);
  }

  const parsedLimit = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const snapshot = await query.get();

  const items = snapshot.docs
    .map((doc) => doc.data())
    .sort((a, b) => {
      const timeA = toIsoTimestamp(a.createdAt) || "";
      const timeB = toIsoTimestamp(b.createdAt) || "";
      return timeB.localeCompare(timeA);
    })
    .slice(0, parsedLimit)
    .map((report) => sanitizeReportForViewer(report, viewerUid));

  return items;
}

/**
 * Lists all reports submitted by the authenticated user.
 *
 * @param {string} ownerUid
 */
async function listReportsByOwner(ownerUid) {
  const db = getDb();
  const snapshot = await db
    .collection(REPORTS_COLLECTION)
    .where("reporterId", "==", ownerUid)
    .get();

  const reports = snapshot.docs
    .map((doc) => doc.data())
    .sort((a, b) => {
      const timeA = toIsoTimestamp(a.createdAt) || "";
      const timeB = toIsoTimestamp(b.createdAt) || "";
      return timeB.localeCompare(timeA);
    });

  return reports.map((report) => sanitizeReportForViewer(report, ownerUid));
}

/**
 * Fetches a single report by ID with private fields sanitized.
 *
 * @param {string} reportId
 * @param {string|null} viewerUid
 */
async function getReportById(reportId, viewerUid = null) {
  if (!reportId || typeof reportId !== "string") {
    throw new AppError("Report ID is required.", 400, "INVALID_REPORT_ID");
  }

  const db = getDb();
  const docSnap = await db.collection(REPORTS_COLLECTION).doc(reportId).get();

  if (!docSnap.exists) {
    throw new AppError("Report not found.", 404, "REPORT_NOT_FOUND");
  }

  const report = docSnap.data();
  return sanitizeReportForViewer(report, viewerUid);
}

/**
 * Tokenizes a string or array of strings into normalized lowercase keywords.
 *
 * @param {unknown} value
 * @returns {Set<string>}
 */
function toTokenSet(value) {
  if (!value) {
    return new Set();
  }
  const text = Array.isArray(value)
    ? value.join(" ")
    : typeof value === "object"
    ? Object.values(value).join(" ")
    : String(value);

  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((token) => token.length >= 2)
  );
}

/**
 * Computes Jaccard-like token overlap ratio in [0, 1].
 *
 * @param {Set<string>} setA
 * @param {Set<string>} setB
 * @returns {number}
 */
function computeTokenOverlap(setA, setB) {
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function dateDistanceInDays(firstValue, secondValue) {
  const toDate = (value) => {
    if (!value) {
      return null;
    }
    if (value && typeof value.toDate === "function") {
      return value.toDate();
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const firstDate = toDate(firstValue);
  const secondDate = toDate(secondValue);
  if (!firstDate || !secondDate) {
    return null;
  }
  return Math.abs(firstDate.getTime() - secondDate.getTime()) / 86400000;
}

/**
 * Scores similarity between a source report and an opposite-type candidate report
 * using extracted visual attributes and public metadata (never private clues).
 *
 * @param {Record<string, any>} source
 * @param {Record<string, any>} candidate
 * @returns {{ score: number, matchedFields: string[] }}
 */
function scoreReportMatch(source, candidate) {
  const srcVis = source.visionAnalysis || {};
  const candVis = candidate.visionAnalysis || {};
  const matchedFields = [];
  let totalScore = 0;

  const weightedChecks = [
    {
      field: "itemCategory",
      weight: 22,
      a: srcVis.itemCategory,
      b: candVis.itemCategory,
    },
    {
      field: "itemName",
      weight: 18,
      a: srcVis.itemName || source.title,
      b: candVis.itemName || candidate.title,
    },
    {
      field: "primaryColour",
      weight: 12,
      a: srcVis.colours?.primary,
      b: candVis.colours?.primary,
    },
    {
      field: "brandOrVisibleText",
      weight: 10,
      a: srcVis.brandOrVisibleText,
      b: candVis.brandOrVisibleText,
    },
    {
      field: "material",
      weight: 6,
      a: srcVis.material,
      b: candVis.material,
    },
    {
      field: "shape",
      weight: 4,
      a: srcVis.shape,
      b: candVis.shape,
    },
    {
      field: "secondaryColours",
      weight: 3,
      a: srcVis.colours?.secondary,
      b: candVis.colours?.secondary,
    },
    {
      field: "distinctiveMarks",
      weight: 3,
      a: srcVis.distinctiveMarks,
      b: candVis.distinctiveMarks,
    },
    {
      field: "accessories",
      weight: 2,
      a: srcVis.accessories,
      b: candVis.accessories,
    },
    {
      field: "location",
      weight: 8,
      a: source.location,
      b: candidate.location,
    },
    {
      field: "description",
      weight: 8,
      a: source.description,
      b: candidate.description,
    },
  ];

  for (const check of weightedChecks) {
    const overlap = computeTokenOverlap(toTokenSet(check.a), toTokenSet(check.b));
    if (overlap > 0) {
      totalScore += overlap * check.weight;
      matchedFields.push(check.field);
    }
  }

  const dateDistance = dateDistanceInDays(
    source.eventDate || source.createdAt,
    candidate.eventDate || candidate.createdAt
  );
  if (dateDistance !== null && dateDistance <= 7) {
    totalScore += 4 * (1 - dateDistance / 7);
    matchedFields.push("date");
  }

  return {
    score: Math.round(totalScore),
    matchedFields,
  };
}

/**
 * Finds ranked opposite-type open report matches for a specific report owned by
 * the authenticated user. Candidate private clues are never exposed.
 *
 * @param {string} reportId
 * @param {string} viewerUid
 * @param {{ minScore?: number, limit?: number }} [options]
 */
async function findMatchesForReport(reportId, viewerUid, options = {}) {
  const db = getDb();
  const sourceSnap = await db.collection(REPORTS_COLLECTION).doc(reportId).get();

  if (!sourceSnap.exists) {
    throw new AppError("Report not found.", 404, "REPORT_NOT_FOUND");
  }

  const sourceReport = sourceSnap.data();
  if (sourceReport.reporterId !== viewerUid) {
    throw new AppError(
      "You are not authorized to view matches for another user's report.",
      403,
      "FORBIDDEN"
    );
  }

  const targetType = sourceReport.type === "lost" ? "found" : "lost";
  const minScore = Math.max(Number(options.minScore) || 15, 0);
  const limit = Math.min(Math.max(Number(options.limit) || 10, 1), 50);

  const candidatesSnap = await db
    .collection(REPORTS_COLLECTION)
    .where("type", "==", targetType)
    .where("status", "==", "open")
    .get();

  const matches = [];
  for (const doc of candidatesSnap.docs) {
    const candidate = doc.data();
    if (candidate.reporterId === viewerUid) {
      continue;
    }

    const { score } = scoreReportMatch(sourceReport, candidate);
    if (score >= minScore) {
      matches.push({
        matchScore: score,
        matchedReport: sanitizeReportForViewer(candidate, viewerUid),
      });
    }
  }

  matches.sort((a, b) => b.matchScore - a.matchScore);

  return {
    sourceReport: sanitizeReportForViewer(sourceReport, viewerUid),
    matches: matches.slice(0, limit),
  };
}

/**
 * Finds matches across all open reports belonging to the authenticated user.
 *
 * @param {string} viewerUid
 * @param {{ minScore?: number, limitPerReport?: number }} [options]
 */
async function findMatchesForUser(viewerUid, options = {}) {
  const db = getDb();
  const userSnap = await db
    .collection(REPORTS_COLLECTION)
    .where("reporterId", "==", viewerUid)
    .where("status", "==", "open")
    .get();

  if (userSnap.empty) {
    return [];
  }

  const results = await Promise.all(
    userSnap.docs.map((doc) =>
      findMatchesForReport(doc.id, viewerUid, {
        minScore: options.minScore,
        limit: options.limitPerReport || 5,
      })
    )
  );

  return results;
}

module.exports = {
  createReport,
  listReports,
  listReportsByOwner,
  getReportById,
  getReportImage,
  findMatchesForReport,
  findMatchesForUser,
  scoreReportMatch,
  createMatchNotificationId,
  findPotentialMatchNotifications,
};
