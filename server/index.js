const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });

const express = require("express");
const cors = require("cors");

const {
  initializeFirebase,
  checkFirestoreConnection,
} = require("./config/firebase");
const reportRoutes = require("./routes/reportRoutes");
const matchRoutes = require("./routes/matchRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const verificationRoutes = require("./routes/verificationRoutes");
const {
  notFoundHandler,
  errorHandler,
} = require("./middleware/errorMiddleware");

const app = express();
const PORT = Number(process.env.PORT) || 5000;

// Attempt Firebase Admin SDK initialization on startup without crashing if
// credentials have not been configured yet.
const firebaseInitStatus = initializeFirebase();
if (!firebaseInitStatus.initialized) {
  console.warn(`[FindMate Server] ${firebaseInitStatus.error}`);
}

const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
    credentials: true,
  })
);
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));

/**
 * GET /api/health (and /health)
 * Reports Express server status, Gemini key presence, and live Firestore connectivity.
 */
async function healthCheckHandler(_req, res) {
  const firestoreStatus = await checkFirestoreConnection();
  const geminiConfigured = Boolean(
    typeof process.env.GEMINI_API_KEY === "string" &&
      process.env.GEMINI_API_KEY.trim()
  );

  res.status(200).json({
    success: true,
    status: firestoreStatus.connected ? "ok" : "degraded",
    service: "findmate-ai-server",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    services: {
      express: { status: "running" },
      gemini: { configured: geminiConfigured },
      firebase: firestoreStatus,
    },
  });
}

app.get("/api/health", healthCheckHandler);
app.get("/health", healthCheckHandler);

app.use("/api/reports", reportRoutes);
app.use("/api/matches", matchRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/verifications", verificationRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[FindMate Server] Listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
