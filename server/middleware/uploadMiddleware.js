const path = require("path");
const multer = require("multer");
const { SUPPORTED_IMAGE_MIME_TYPES } = require("../agents/visionAgent");
const { AppError } = require("./errorMiddleware");

const MAX_UPLOAD_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const SUPPORTED_EXTENSIONS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
  ".gif",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    const rawMime = (file?.mimetype || "").split(";")[0].trim().toLowerCase();
    const normalizedMime =
      rawMime === "image/jpg"
        ? "image/jpeg"
        : rawMime === "image/x-png"
        ? "image/png"
        : rawMime;

    const ext = path.extname(file?.originalname || "").toLowerCase();
    const isGenericBinaryWithImageExt =
      (!normalizedMime || normalizedMime === "application/octet-stream") &&
      SUPPORTED_EXTENSIONS.has(ext);

    if (
      !SUPPORTED_IMAGE_MIME_TYPES.has(normalizedMime) &&
      !isGenericBinaryWithImageExt
    ) {
      return callback(
        new AppError(
          `Unsupported file type "${rawMime || ext}". Allowed types: ${Array.from(
            SUPPORTED_IMAGE_MIME_TYPES
          ).join(", ")}.`,
          400,
          "UNSUPPORTED_IMAGE_TYPE"
        )
      );
    }

    return callback(null, true);
  },
});

const uploadItemImage = upload.single("image");

module.exports = {
  uploadItemImage,
  MAX_UPLOAD_SIZE_BYTES,
};
