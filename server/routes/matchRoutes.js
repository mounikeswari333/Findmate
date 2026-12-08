const express = require("express");
const { authenticateFirebaseToken } = require("../middleware/authMiddleware");
const {
  findMatchesForReport,
  findMatchesForUser,
} = require("../services/reportService");

const router = express.Router();

// All match retrieval endpoints require Firebase ID token authentication.
router.use(authenticateFirebaseToken);

/**
 * GET /api/matches
 * Retrieve potential matches across all open reports owned by the authenticated user.
 */
router.get("/", async (req, res, next) => {
  try {
    const { minScore, limit } = req.query;
    const matches = await findMatchesForUser(req.user.uid, {
      minScore: minScore !== undefined ? Number(minScore) : undefined,
      limitPerReport: limit !== undefined ? Number(limit) : undefined,
    });

    return res.status(200).json({
      success: true,
      data: matches,
    });
  } catch (error) {
    return next(error);
  }
});

/**
 * GET /api/matches/:reportId
 * Retrieve ranked candidate matches for a specific report owned by the user.
 */
router.get("/:reportId", async (req, res, next) => {
  try {
    const { minScore, limit } = req.query;
    const result = await findMatchesForReport(req.params.reportId, req.user.uid, {
      minScore: minScore !== undefined ? Number(minScore) : undefined,
      limit: limit !== undefined ? Number(limit) : undefined,
    });

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
