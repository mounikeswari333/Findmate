const { createHash } = require("crypto");
const { admin, getDb } = require("../config/firebase");
const { generateVerificationQuestions } = require("../agents/visionAgent");
const { AppError } = require("../middleware/errorMiddleware");
const { scoreReportMatch } = require("./reportService");

const REPORTS_COLLECTION = "reports";
const VERIFICATIONS_COLLECTION = "verifications";
const MINIMUM_MATCH_SCORE = 15;
const CONTACT_PHONE_PATTERN = /^\+?[0-9][0-9\s().-]{6,19}$/;
const CONTACT_EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const LONG_NUMBER_PATTERN = /(?:\+?\d[\d\s().-]{7,}\d)/;

function createVerificationId(lostReportId, foundReportId) {
  return createHash("sha256")
    .update([lostReportId, foundReportId].sort().join(":"))
    .digest("hex");
}

function requireIdentifier(value, label) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > 128
  ) {
    throw new AppError(`${label} is required.`, 400, "INVALID_VERIFICATION");
  }
  return value.trim();
}

async function getReportSnapshot(db, reportId) {
  const snapshot = await db.collection(REPORTS_COLLECTION).doc(reportId).get();
  if (!snapshot.exists) {
    throw new AppError("A report in this potential match is unavailable.", 404, "REPORT_NOT_FOUND");
  }
  return snapshot.data();
}

function getViewerRole(record, viewerUid) {
  if (record.lostOwnerUid === viewerUid) {
    return "lostOwner";
  }
  if (record.foundOwnerUid === viewerUid) {
    return "foundOwner";
  }
  throw new AppError(
    "You are not allowed to view this verification.",
    403,
    "FORBIDDEN"
  );
}

function sanitizeVerification(record, viewerUid) {
  const role = getViewerRole(record, viewerUid);
  const contactConsent = record.contactConsent || {};
  const bothConsented =
    Boolean(contactConsent.lostOwner) && Boolean(contactConsent.foundOwner);
  const contacts =
    record.status === "verified" && bothConsented
      ? {
          lostOwner: record.contactDetails?.lostOwner || null,
          foundOwner: record.contactDetails?.foundOwner || null,
        }
      : null;

  return {
    id: record.id,
    lostReport: {
      id: record.lostReportId,
      title: record.lostReportTitle,
    },
    foundReport: {
      id: record.foundReportId,
      title: record.foundReportTitle,
    },
    role,
    status: record.status,
    questions: record.questions || [],
    answers: record.answers || {},
    aiGenerated: Boolean(record.aiGenerated),
    aiNote: record.aiNote || null,
    contactConsent: {
      yours: Boolean(contactConsent[role]),
      bothAgreed: bothConsented,
    },
    contacts,
    createdAt: record.createdAt || null,
    updatedAt: record.updatedAt || null,
  };
}

async function getVerification(caseId, viewerUid) {
  const db = getDb();
  const snapshot = await db
    .collection(VERIFICATIONS_COLLECTION)
    .doc(caseId)
    .get();
  if (!snapshot.exists) {
    throw new AppError("Verification not found.", 404, "VERIFICATION_NOT_FOUND");
  }
  return sanitizeVerification(snapshot.data(), viewerUid);
}

async function startVerification({ lostReportId, foundReportId, viewerUid }) {
  const lostId = requireIdentifier(lostReportId, "Lost report");
  const foundId = requireIdentifier(foundReportId, "Found report");
  if (lostId === foundId) {
    throw new AppError(
      "A report cannot be matched with itself.",
      400,
      "INVALID_VERIFICATION"
    );
  }

  const db = getDb();
  const [lostReport, foundReport] = await Promise.all([
    getReportSnapshot(db, lostId),
    getReportSnapshot(db, foundId),
  ]);
  if (lostReport.type !== "lost" || foundReport.type !== "found") {
    throw new AppError(
      "Choose one lost report and one found report.",
      400,
      "INVALID_REPORT_PAIR"
    );
  }
  if (
    !lostReport.reporterId ||
    !foundReport.reporterId ||
    lostReport.reporterId === foundReport.reporterId
  ) {
    throw new AppError(
      "A potential match must involve two different report owners.",
      400,
      "INVALID_REPORT_PAIR"
    );
  }
  if (![lostReport.reporterId, foundReport.reporterId].includes(viewerUid)) {
    throw new AppError(
      "Only a report owner can start this verification.",
      403,
      "FORBIDDEN"
    );
  }
  if (lostReport.status !== "open" || foundReport.status !== "open") {
    throw new AppError(
      "Both reports must still be open to verify a potential match.",
      409,
      "REPORT_NOT_OPEN"
    );
  }

  const matchScore = scoreReportMatch(lostReport, foundReport).score;
  if (matchScore < MINIMUM_MATCH_SCORE) {
    throw new AppError(
      "These reports do not currently meet the potential-match threshold.",
      409,
      "NOT_A_POTENTIAL_MATCH"
    );
  }

  const id = createVerificationId(lostId, foundId);
  const ref = db.collection(VERIFICATIONS_COLLECTION).doc(id);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      const now = admin.firestore.FieldValue.serverTimestamp();
      transaction.set(ref, {
        id,
        lostReportId: lostId,
        foundReportId: foundId,
        lostOwnerUid: lostReport.reporterId,
        foundOwnerUid: foundReport.reporterId,
        lostReportTitle: lostReport.title || "Lost item",
        foundReportTitle: foundReport.title || "Found item",
        status: "awaiting_questions",
        questions: [],
        answers: {},
        aiGenerated: false,
        contactConsent: { lostOwner: false, foundOwner: false },
        contactDetails: { lostOwner: null, foundOwner: null },
        createdAt: now,
        updatedAt: now,
      });
    } else {
      getViewerRole(snapshot.data(), viewerUid);
    }
  });

  return getVerification(id, viewerUid);
}

async function createQuestions(caseId, viewerUid) {
  const db = getDb();
  const ref = db.collection(VERIFICATIONS_COLLECTION).doc(caseId);
  const snapshot = await ref.get();
  if (!snapshot.exists) {
    throw new AppError("Verification not found.", 404, "VERIFICATION_NOT_FOUND");
  }
  const record = snapshot.data();
  if (getViewerRole(record, viewerUid) !== "foundOwner") {
    throw new AppError(
      "Only the finder can prepare ownership questions.",
      403,
      "FORBIDDEN"
    );
  }
  if (record.status === "verified" || record.status === "not_verified") {
    throw new AppError(
      "This ownership check has already been reviewed.",
      409,
      "VERIFICATION_ALREADY_REVIEWED"
    );
  }
  if (Array.isArray(record.questions) && record.questions.length > 0) {
    return getVerification(caseId, viewerUid);
  }

  const foundReport = await getReportSnapshot(db, record.foundReportId);
  const generated = await generateVerificationQuestions(
    foundReport.visionAnalysis || {}
  );
  const questions = generated.questions.slice(0, 3).map((text, index) => ({
    id: `question-${index + 1}`,
    text,
  }));
  if (questions.length < 2) {
    throw new AppError(
      "Verification questions could not be prepared. Please try again.",
      503,
      "QUESTIONS_UNAVAILABLE"
    );
  }

  await ref.update({
    questions,
    status: "awaiting_answers",
    aiGenerated: generated.aiGenerated,
    aiNote: generated.aiGenerated
      ? null
      : "AI suggestions are temporarily unavailable. Safe questions are ready to use.",
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  return getVerification(caseId, viewerUid);
}

async function submitAnswer({ caseId, viewerUid, questionId, answer }) {
  if (typeof answer !== "string" || answer.trim().length < 3 || answer.trim().length > 500) {
    throw new AppError(
      "Please enter an answer between 3 and 500 characters.",
      400,
      "INVALID_ANSWER"
    );
  }
  if (CONTACT_EMAIL_PATTERN.test(answer) || LONG_NUMBER_PATTERN.test(answer)) {
    throw new AppError(
      "Keep phone numbers and email addresses out of verification answers. You can share contact details after ownership is verified.",
      400,
      "CONTACT_IN_ANSWER"
    );
  }

  const db = getDb();
  const ref = db.collection(VERIFICATIONS_COLLECTION).doc(caseId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new AppError("Verification not found.", 404, "VERIFICATION_NOT_FOUND");
    }
    const record = snapshot.data();
    if (getViewerRole(record, viewerUid) !== "lostOwner") {
      throw new AppError(
        "Only the person who reported the lost item can answer these questions.",
        403,
        "FORBIDDEN"
      );
    }
    if (!record.questions?.some((question) => question.id === questionId)) {
      throw new AppError("Question not found.", 404, "QUESTION_NOT_FOUND");
    }
    if (record.status === "verified" || record.status === "not_verified") {
      throw new AppError(
        "This ownership check has already been reviewed.",
        409,
        "VERIFICATION_ALREADY_REVIEWED"
      );
    }

    const answers = {
      ...(record.answers || {}),
      [questionId]: answer.trim(),
    };
    const allAnswered = record.questions.every((question) => answers[question.id]);
    transaction.update(ref, {
      answers,
      status: allAnswered ? "ready_for_review" : "awaiting_answers",
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  return getVerification(caseId, viewerUid);
}

async function reviewVerification({ caseId, viewerUid, decision }) {
  if (decision !== "verified" && decision !== "not_verified") {
    throw new AppError(
      "Choose whether the ownership details are verified.",
      400,
      "INVALID_DECISION"
    );
  }

  const db = getDb();
  const ref = db.collection(VERIFICATIONS_COLLECTION).doc(caseId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new AppError("Verification not found.", 404, "VERIFICATION_NOT_FOUND");
    }
    const record = snapshot.data();
    if (getViewerRole(record, viewerUid) !== "foundOwner") {
      throw new AppError(
        "Only the finder can review ownership answers.",
        403,
        "FORBIDDEN"
      );
    }
    if (
      !record.questions?.length ||
      !record.questions.every((question) => record.answers?.[question.id])
    ) {
      throw new AppError(
        "Wait until the ownership questions have been answered.",
        409,
        "ANSWERS_INCOMPLETE"
      );
    }
    transaction.update(ref, {
      status: decision,
      reviewedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  return getVerification(caseId, viewerUid);
}

async function setContactConsent({
  caseId,
  viewerUid,
  email,
  emailVerified,
  consent,
  phone,
}) {
  if (typeof consent !== "boolean") {
    throw new AppError(
      "Choose whether you want to share your contact details.",
      400,
      "INVALID_CONTACT_CONSENT"
    );
  }
  const normalizedPhone = typeof phone === "string" ? phone.trim() : "";
  if (normalizedPhone && !CONTACT_PHONE_PATTERN.test(normalizedPhone)) {
    throw new AppError(
      "Enter a valid phone number or leave the field blank.",
      400,
      "INVALID_PHONE"
    );
  }
  if (consent && !normalizedPhone && !(emailVerified && email)) {
    throw new AppError(
      "Add a phone number or use a verified account email before sharing contact details.",
      400,
      "CONTACT_METHOD_REQUIRED"
    );
  }

  const db = getDb();
  const ref = db.collection(VERIFICATIONS_COLLECTION).doc(caseId);
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) {
      throw new AppError("Verification not found.", 404, "VERIFICATION_NOT_FOUND");
    }
    const record = snapshot.data();
    const role = getViewerRole(record, viewerUid);
    if (record.status !== "verified") {
      throw new AppError(
        "Contact details are available only after the finder verifies ownership.",
        409,
        "OWNERSHIP_NOT_VERIFIED"
      );
    }

    const contactConsent = { ...(record.contactConsent || {}), [role]: consent };
    const contactDetails = { ...(record.contactDetails || {}) };
    contactDetails[role] = consent
      ? {
          email: emailVerified ? email || null : null,
          phone: normalizedPhone || null,
        }
      : null;

    transaction.update(ref, {
      contactConsent,
      contactDetails,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });

  return getVerification(caseId, viewerUid);
}

module.exports = {
  createVerificationId,
  startVerification,
  getVerification,
  createQuestions,
  submitAnswer,
  reviewVerification,
  setContactConsent,
};
