const express = require("express");
const { authenticateFirebaseToken } = require("../middleware/authMiddleware");
const { uploadItemImage } = require("../middleware/uploadMiddleware");
const {
  createReport,
  listReports,
  listReportsByOwner,
  getReportById,
  getReportImage,
} = require("../services/reportService");

const router = express.Router();

// All report endpoints require a valid Firebase ID token.
router.use(authenticateFirebaseToken);

/**
 * POST /api/reports/lost
 * Submit a lost-item report with an optional uploaded image and public description.
 */
router.post("/lost", uploadItemImage, async (req, res, next) => {
  try {
    const report = await createReport({
      type: "lost",
      user: req.user,
      payload: req.body || {},
      file: req.file || null,
    });

    return res.status(201).json({
      success: true,
      data: report,
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * POST /api/reports/found
 * Submit a found-item report with an optional uploaded image and public description.
 */
router.post("/found", uploadItemImage, async (req, res, next) => {
  try {
    const report = await createReport({
      type: "found",
      user: req.user,
      payload: req.body || {},
      file: req.file || null,
    });

    return res.status(201).json({
      success: true,
      data: report,
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/reports/mine
 * Retrieve all reports created by the authenticated user.
 */
router.get("/mine", async (req, res, next) => {
  try {
    const reports = await listReportsByOwner(req.user.uid);
    return res.status(200).json({
      success: true,
      data: reports,
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/reports/:id/image
 * Stream a report photo only to an authenticated community member.
 */
router.get("/:id/image", async (req, res, next) => {
  try {
    const image = await getReportImage(req.params.id);
    res.set({
      "Cache-Control": "private, max-age=300",
      "Content-Type": image.mimeType,
      "X-Content-Type-Options": "nosniff",
    });
    return res.status(200).send(image.buffer);
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/reports
 * List lost/found reports (sanitized: private data and other users' emails omitted).
 */
router.get("/", async (req, res, next) => {
  try {
    const { type, status, limit } = req.query;
    const reports = await listReports({
      type: typeof type === "string" ? type : undefined,
      status: typeof status === "string" ? status : undefined,
      limit: limit ? Number(limit) : undefined,
      viewerUid: req.user.uid,
    });

    return res.status(200).json({
      success: true,
      data: reports,
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/reports/:id
 * Get a single sanitized report by ID.
 */
router.get("/:id", async (req, res, next) => {
  try {
    const report = await getReportById(req.params.id, req.user.uid);
    return res.status(200).json({
      success: true,
      data: report,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
