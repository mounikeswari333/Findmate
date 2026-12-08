const { getAuth } = require("../config/firebase");
const { AppError } = require("./errorMiddleware");

/**
 * Verifies the Firebase ID token from the Authorization Bearer header
 * and attaches the authenticated user to `req.user`.
 */
async function authenticateFirebaseToken(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      throw new AppError(
        "Missing or invalid Authorization header. Expected: Bearer <Firebase ID token>.",
        401,
        "UNAUTHORIZED"
      );
    }

    const idToken = authHeader.slice("Bearer ".length).trim();
    if (!idToken) {
      throw new AppError(
        "Firebase ID token is required.",
        401,
        "UNAUTHORIZED"
      );
    }

    const auth = getAuth();
    let decodedToken;
    try {
      decodedToken = await auth.verifyIdToken(idToken);
    } catch (error) {
      const code = error?.code || "";
      if (code === "auth/id-token-expired") {
        throw new AppError(
          "Firebase ID token has expired. Please sign in again.",
          401,
          "TOKEN_EXPIRED"
        );
      }
      if (code === "auth/id-token-revoked") {
        throw new AppError(
          "Firebase ID token has been revoked.",
          401,
          "TOKEN_REVOKED"
        );
      }
      throw new AppError(
        "Invalid Firebase ID token.",
        401,
        "INVALID_TOKEN"
      );
    }

    req.user = {
      uid: decodedToken.uid,
      email: decodedToken.email || null,
      emailVerified: Boolean(decodedToken.email_verified),
      name: decodedToken.name || null,
      picture: decodedToken.picture || null,
    };

    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  authenticateFirebaseToken,
};
