const assert = require("node:assert/strict");
const { test } = require("node:test");
const genaiPath = require.resolve("@google/genai");
const modelAttempts = [];
let generateContent;

class FakeGoogleGenAI {
  constructor() {
    this.models = {
      list: async () => ({
        page: [
          {
            name: "models/gemini-3.1-flash-lite",
            supportedActions: ["generateContent"],
          },
          {
            name: "models/gemini-3-flash-preview",
            supportedActions: ["generateContent"],
          },
          {
            name: "models/gemini-2.5-flash",
            supportedActions: ["generateContent"],
          },
        ],
      }),
      generateContent: async (params) => {
        modelAttempts.push(params.model);
        return generateContent(params);
      },
    };
  }
}

require.cache[genaiPath] = {
  id: genaiPath,
  filename: genaiPath,
  loaded: true,
  exports: {
    GoogleGenAI: FakeGoogleGenAI,
    Type: { OBJECT: "OBJECT", STRING: "STRING", ARRAY: "ARRAY" },
  },
};

const {
  analyzeItemImage,
  generateVerificationQuestions,
  VisionAgentError,
  detectImageMimeType,
  isRetriableModelError,
  mapGeminiError,
  validateImageInput,
} = require("../agents/visionAgent");

const signatures = [
  ["image/jpeg", [0xff, 0xd8, 0xff, 0xe0]],
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ["image/gif", Buffer.from("GIF89a")],
  ["image/webp", Buffer.from("RIFFxxxxWEBP")],
  ["image/heic", Buffer.from("xxxxftypheic")],
  ["image/heif", Buffer.from("xxxxftypheif")],
];

test("detects and validates the actual MIME type for supported image signatures", () => {
  for (const [mimeType, signature] of signatures) {
    const buffer = Buffer.from(signature);
    assert.equal(detectImageMimeType(buffer), mimeType);
    assert.equal(
      validateImageInput(buffer, "application/octet-stream").normalizedMimeType,
      mimeType
    );
  }

  const renamedJpeg = validateImageInput(
    Buffer.from(signatures[0][1]),
    "image/png"
  );
  assert.equal(renamedJpeg.normalizedMimeType, "image/jpeg");
});

test("rejects empty, corrupt, unsupported, and over-limit image buffers", () => {
  assert.throws(
    () => validateImageInput(Buffer.alloc(0), "image/png"),
    { code: "EMPTY_IMAGE" }
  );
  assert.throws(
    () => validateImageInput(Buffer.from("not an image"), "image/png"),
    { code: "CORRUPT_OR_MISMATCHED_IMAGE" }
  );
  assert.throws(
    () => validateImageInput(Buffer.from("unsupported image"), "image/tiff"),
    { code: "UNSUPPORTED_IMAGE_TYPE" }
  );
  assert.throws(
    () =>
      validateImageInput(
        Buffer.alloc(10 * 1024 * 1024 + 1),
        "image/png"
      ),
    { code: "IMAGE_TOO_LARGE", statusCode: 413 }
  );
});

test("maps retryable Gemini failures and invalid API keys to safe errors", () => {
  assert.equal(isRetriableModelError({ status: 404 }), true);
  assert.equal(isRetriableModelError({ status: 503 }), true);
  assert.equal(isRetriableModelError({ status: 429 }), true);
  assert.equal(isRetriableModelError({ status: 400 }), false);

  const invalidKey = mapGeminiError({
    status: 400,
    message: "API_KEY_INVALID: AIza123456789012345678901234567890",
  });
  assert.ok(invalidKey instanceof VisionAgentError);
  assert.equal(invalidKey.code, "GEMINI_AUTH_ERROR");
  assert.equal(invalidKey.message.includes("AIza"), false);

  const rateLimited = mapGeminiError({
    status: 429,
    message: "RESOURCE_EXHAUSTED",
  });
  assert.equal(rateLimited.code, "GEMINI_RATE_LIMITED");
});

test("retries temporary 503 and rate-limit failures and falls back on 404", async () => {
  const previousApiKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_VISION_MODEL;
  process.env.GEMINI_API_KEY = "test-key-not-a-real-credential";
  process.env.GEMINI_VISION_MODEL = "gemini-3.1-flash-lite";

  try {
    for (const status of [503, 429, 404]) {
      modelAttempts.length = 0;
      generateContent = async ({ model }) => {
        if (model === "gemini-3.1-flash-lite") {
          throw Object.assign(new Error("Temporary upstream failure"), {
            status,
          });
        }
        return {
          text: "{}",
          candidates: [{ finishReason: "STOP" }],
        };
      };

      const result = await analyzeItemImage(
        Buffer.from(signatures[1][1]),
        "image/png"
      );
      assert.equal(result.itemName, null);
      const preferredAttempts = modelAttempts.filter(
        (model) => model === "gemini-3.1-flash-lite"
      ).length;
      assert.equal(preferredAttempts, status === 404 ? 1 : 3);
      assert.equal(modelAttempts.at(-1), "gemini-3-flash-preview");
    }
  } finally {
    if (previousApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousApiKey;
    }
    if (previousModel === undefined) {
      delete process.env.GEMINI_VISION_MODEL;
    } else {
      process.env.GEMINI_VISION_MODEL = previousModel;
    }
  }
});

test("generates item-aware ownership questions and uses safe prompts without an API key", async () => {
  const previousApiKey = process.env.GEMINI_API_KEY;
  const previousModel = process.env.GEMINI_VISION_MODEL;
  process.env.GEMINI_API_KEY = "test-key-not-a-real-credential";
  process.env.GEMINI_VISION_MODEL = "gemini-3.1-flash-lite";

  try {
    generateContent = async (params) => {
      assert.match(params.config.systemInstruction, /never ask for passwords/i);
      return {
        text: JSON.stringify({
          questions: [
            "What unique detail is not visible in the public photo?",
            "Was anything attached to the item? Describe that feature.",
          ],
        }),
        candidates: [{ finishReason: "STOP" }],
      };
    };
    const generated = await generateVerificationQuestions({
      itemCategory: "Bag",
      itemName: "Canvas backpack",
      colours: { primary: "blue", secondary: ["green"] },
    });
    assert.equal(generated.aiGenerated, true);
    assert.equal(generated.questions.length, 2);

    delete process.env.GEMINI_API_KEY;
    const fallback = await generateVerificationQuestions({
      itemCategory: "Wallet",
    });
    assert.equal(fallback.aiGenerated, false);
    assert.equal(fallback.questions.length, 3);
    assert.match(fallback.questions[0], /Wallet/);
  } finally {
    if (previousApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = previousApiKey;
    }
    if (previousModel === undefined) {
      delete process.env.GEMINI_VISION_MODEL;
    } else {
      process.env.GEMINI_VISION_MODEL = previousModel;
    }
  }
});
