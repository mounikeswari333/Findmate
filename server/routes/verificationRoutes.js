const express = require("express");
const { authenticateFirebaseToken } = require("../middleware/authMiddleware");
const {
  startVerification,
  getVerification,
  createQuestions,
  submitAnswer,
  reviewVerification,
  setContactConsent,
} = require("../services/verificationService");

const router = express.Router();
router.use(authenticateFirebaseToken);

router.post("/", async (req, res, next) => {
  try {
    const verification = await startVerification({
      lostReportId: req.body?.lostReportId,
      foundReportId: req.body?.foundReportId,
      viewerUid: req.user.uid,
    });
    return res.status(200).json({ success: true, data: verification });
  } catch (error) {
    return next(error);
  }
});

router.get("/:caseId", async (req, res, next) => {
  try {
    const verification = await getVerification(req.params.caseId, req.user.uid);
    return res.status(200).json({ success: true, data: verification });
  } catch (error) {
    return next(error);
  }
});

router.post("/:caseId/questions", async (req, res, next) => {
  try {
    const verification = await createQuestions(
      req.params.caseId,
      req.user.uid
    );
    return res.status(200).json({ success: true, data: verification });
  } catch (error) {
    return next(error);
  }
});

router.put("/:caseId/answers/:questionId", async (req, res, next) => {
  try {
    const verification = await submitAnswer({
      caseId: req.params.caseId,
      questionId: req.params.questionId,
      answer: req.body?.answer,
      viewerUid: req.user.uid,
    });
    return res.status(200).json({ success: true, data: verification });
  } catch (error) {
    return next(error);
  }
});

router.patch("/:caseId/review", async (req, res, next) => {
  try {
    const verification = await reviewVerification({
      caseId: req.params.caseId,
      decision: req.body?.decision,
      viewerUid: req.user.uid,
    });
    return res.status(200).json({ success: true, data: verification });
  } catch (error) {
    return next(error);
  }
});

router.patch("/:caseId/contact", async (req, res, next) => {
  try {
    const verification = await setContactConsent({
      caseId: req.params.caseId,
      viewerUid: req.user.uid,
      email: req.user.email,
      emailVerified: req.user.emailVerified,
      consent: req.body?.consent,
      phone: req.body?.phone,
    });
    return res.status(200).json({ success: true, data: verification });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
