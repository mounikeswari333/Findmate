const fs = require("fs");
const path = require("path");
const admin = require("firebase-admin");
const { getStorage } = require("firebase-admin/storage");
const { AppError } = require("../middleware/errorMiddleware");

const SERVER_ROOT = path.resolve(__dirname, "..");

let firebaseState = {
  configured: false,
  initialized: false,
  source: null,
  projectId: null,
  error: "Firebase has not been initialized yet.",
};

/**
 * Parses a raw or base64-encoded service account JSON string.
 *
 * @param {string} rawValue
 * @returns {Record<string, unknown>}
 */
function parseServiceAccountJson(rawValue) {
  const trimmed = rawValue.trim();
  const jsonText = trimmed.startsWith("{")
    ? trimmed
    : Buffer.from(trimmed, "base64").toString("utf8");

  const parsed = JSON.parse(jsonText);
  if (typeof parsed.private_key === "string") {
    parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
  }
  return parsed;
}

/**
 * Resolves Firebase Admin SDK configuration from environment variables.
 *
 * @returns {{ options: import("firebase-admin").AppOptions, source: string, projectId: string|null } | null}
 */
function resolveFirebaseOptions() {
  const storageBucket = process.env.FIREBASE_STORAGE_BUCKET?.trim() || undefined;

  // 1. Inline JSON (raw or base64) via FIREBASE_SERVICE_ACCOUNT_JSON
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()) {
    const serviceAccount = parseServiceAccountJson(
      process.env.FIREBASE_SERVICE_ACCOUNT_JSON
    );
    return {
      options: {
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID,
        ...(storageBucket ? { storageBucket } : {}),
      },
      source: "FIREBASE_SERVICE_ACCOUNT_JSON",
      projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID || null,
    };
  }

  // 2. Service account file path via FIREBASE_SERVICE_ACCOUNT_PATH or GOOGLE_APPLICATION_CREDENTIALS
  const configuredPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim() ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();

  if (configuredPath) {
    const resolvedPath = path.isAbsolute(configuredPath)
      ? configuredPath
      : path.resolve(SERVER_ROOT, configuredPath);

    if (!fs.existsSync(resolvedPath)) {
      throw new Error(
        `Firebase service account file not found at "${resolvedPath}".`
      );
    }

    const fileContents = fs.readFileSync(resolvedPath, "utf8");
    const serviceAccount = parseServiceAccountJson(fileContents);

    return {
      options: {
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID,
        ...(storageBucket ? { storageBucket } : {}),
      },
      source: process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim()
        ? "FIREBASE_SERVICE_ACCOUNT_PATH"
        : "GOOGLE_APPLICATION_CREDENTIALS",
      projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID || null,
    };
  }

  // 3. Individual environment variables
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.trim();

  if (projectId && clientEmail && privateKey) {
    return {
      options: {
        credential: admin.credential.cert({
          projectId,
          clientEmail,
          privateKey: privateKey.replace(/\\n/g, "\n"),
        }),
        projectId,
        ...(storageBucket ? { storageBucket } : {}),
      },
      source: "FIREBASE_ENV_VARS",
      projectId,
    };
  }

  // 4. Local Firebase emulator support
  if (
    process.env.FIRESTORE_EMULATOR_HOST?.trim() ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim()
  ) {
    const emulatorProjectId = projectId || "findmate-local";
    return {
      options: {
        projectId: emulatorProjectId,
        ...(storageBucket ? { storageBucket } : {}),
      },
      source: "FIREBASE_EMULATOR",
      projectId: emulatorProjectId,
    };
  }

  return null;
}

/**
 * Initializes the Firebase Admin SDK once without crashing the process if
 * credentials have not been configured yet.
 *
 * @returns {{ configured: boolean, initialized: boolean, source: string|null, projectId: string|null, error: string|null }}
 */
function initializeFirebase() {
  if (admin.apps.length > 0) {
    const existingApp = admin.app();
    firebaseState = {
      configured: true,
      initialized: true,
      source: firebaseState.source || "existing_app",
      projectId: existingApp.options?.projectId || firebaseState.projectId,
      error: null,
    };
    return { ...firebaseState };
  }

  try {
    const resolved = resolveFirebaseOptions();
    if (!resolved) {
      firebaseState = {
        configured: false,
        initialized: false,
        source: null,
        projectId: null,
        error:
          "Firebase credentials are not configured. Set FIREBASE_SERVICE_ACCOUNT_PATH, FIREBASE_SERVICE_ACCOUNT_JSON, or FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY.",
      };
      return { ...firebaseState };
    }

    admin.initializeApp(resolved.options);
    firebaseState = {
      configured: true,
      initialized: true,
      source: resolved.source,
      projectId: resolved.projectId,
      error: null,
    };
    return { ...firebaseState };
  } catch (error) {
    firebaseState = {
      configured: false,
      initialized: false,
      source: null,
      projectId: null,
      error: error?.message || "Failed to initialize Firebase Admin SDK.",
    };
    return { ...firebaseState };
  }
}

/**
 * Returns the Firestore database instance, initializing Firebase if needed.
 *
 * @returns {import("firebase-admin/firestore").Firestore}
 */
function getDb() {
  if (!firebaseState.initialized && admin.apps.length === 0) {
    initializeFirebase();
  }

  if (!firebaseState.initialized || admin.apps.length === 0) {
    throw new AppError(
      "The FindMate data service is temporarily unavailable.",
      503,
      "FIREBASE_NOT_CONFIGURED"
    );
  }

  return admin.firestore();
}

/**
 * Returns the Firebase Auth instance, initializing Firebase if needed.
 *
 * @returns {import("firebase-admin/auth").Auth}
 */
function getAuth() {
  if (!firebaseState.initialized && admin.apps.length === 0) {
    initializeFirebase();
  }

  if (!firebaseState.initialized || admin.apps.length === 0) {
    throw new AppError(
      "The FindMate sign-in service is temporarily unavailable.",
      503,
      "FIREBASE_NOT_CONFIGURED"
    );
  }

  return admin.auth();
}

/**
 * Returns the configured Firebase Storage bucket for private report images.
 *
 * @returns {import("@google-cloud/storage").Bucket}
 */
function getStorageBucket() {
  if (!firebaseState.initialized && admin.apps.length === 0) {
    initializeFirebase();
  }

  if (!firebaseState.initialized || admin.apps.length === 0) {
    throw new AppError(
      "Report photo storage is temporarily unavailable.",
      503,
      "FIREBASE_NOT_CONFIGURED"
    );
  }

  const bucketName =
    process.env.FIREBASE_STORAGE_BUCKET?.trim() ||
    admin.app().options.storageBucket;
  if (!bucketName) {
    throw new AppError(
      "Report photo storage is not ready yet.",
      503,
      "STORAGE_NOT_CONFIGURED"
    );
  }

  return getStorage().bucket(bucketName);
}

/**
 * Returns the current non-secret Firebase configuration state.
 */
function getFirebaseStatus() {
  return { ...firebaseState };
}

/**
 * Tests actual Firestore connectivity via a lightweight metadata query.
 *
 * @param {number} [timeoutMs=3000]
 * @returns {Promise<{ configured: boolean, connected: boolean, projectId: string|null, error: string|null }>}
 */
async function checkFirestoreConnection(timeoutMs = 3000) {
  if (!firebaseState.initialized && admin.apps.length === 0) {
    initializeFirebase();
  }

  if (!firebaseState.initialized || admin.apps.length === 0) {
    return {
      configured: false,
      connected: false,
      projectId: null,
      error: firebaseState.error,
    };
  }

  let timer;
  try {
    const db = admin.firestore();
    await Promise.race([
      db.listCollections(),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Firestore connectivity check timed out.")),
          timeoutMs
        );
      }),
    ]);

    return {
      configured: true,
      connected: true,
      projectId: firebaseState.projectId,
      error: null,
    };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      projectId: firebaseState.projectId,
      error: error?.message || "Unable to reach Firestore.",
    };
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

module.exports = {
  admin,
  initializeFirebase,
  getDb,
  getAuth,
  getStorageBucket,
  getFirebaseStatus,
  checkFirestoreConnection,
};
