const multer = require("multer");

/**
 * Operational application error with HTTP status code and machine-readable code.
 */
class AppError extends Error {
  /**
   * @param {string} message
   * @param {number} [statusCode=500]
   * @param {string} [code="INTERNAL_ERROR"]
   * @param {unknown} [details=null]
   */
  constructor(message, statusCode = 500, code = "INTERNAL_ERROR", details = null) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Handles requests to undefined API routes.
 */
function notFoundHandler(_req, _res, next) {
  next(
    new AppError(
      "This FindMate feature is unavailable.",
      404,
      "ROUTE_NOT_FOUND"
    )
  );
}

/**
 * Central Express error handling middleware.
 */
function errorHandler(err, req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        error: {
          code: "FILE_TOO_LARGE",
          message: "Uploaded image exceeds the maximum allowed file size.",
        },
      });
    }

    if (err.code === "LIMIT_UNEXPECTED_FILE") {
      return res.status(400).json({
        success: false,
        error: {
          code: "UNEXPECTED_FILE_FIELD",
          message: 'Unexpected upload field. Send the image under the "image" field.',
        },
      });
    }

    return res.status(400).json({
      success: false,
      error: {
        code: "UPLOAD_ERROR",
          message: "The image could not be uploaded. Please try another file.",
      },
    });
  }

  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({
      success: false,
      error: {
        code: "INVALID_JSON_BODY",
        message: "Request body contains invalid JSON.",
      },
    });
  }

  if (err?.name === "VisionAgentError") {
    return res.status(err.statusCode || 500).json({
      success: false,
      error: {
        code: err.code || "VISION_AGENT_ERROR",
        message: err.message,
      },
    });
  }

  if (err instanceof AppError || err?.name === "AppError") {
    const payload = {
      code: err.code || "APP_ERROR",
      message: err.message,
    };
    if (err.details !== null && err.details !== undefined) {
      payload.details = err.details;
    }
    return res.status(err.statusCode || 500).json({
      success: false,
      error: payload,
    });
  }

  console.error("[FindMate Server Error]", err);

  return res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_SERVER_ERROR",
      message: "An unexpected server error occurred. Please try again.",
    },
  });
}

module.exports = {
  AppError,
  notFoundHandler,
  errorHandler,
};
