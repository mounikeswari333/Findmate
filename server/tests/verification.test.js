const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");

const collections = {
  reports: new Map(),
  verifications: new Map(),
};

function snapshot(id, data) {
  return {
    id,
    exists: Boolean(data),
    data: () => (data ? { ...data } : undefined),
  };
}

const db = {
  collection(name) {
    return {
      doc(id) {
        return {
          id,
          collectionName: name,
          get: async () => snapshot(id, collections[name].get(id)),
          update: async (updates) => {
            const existing = collections[name].get(id);
            collections[name].set(id, { ...existing, ...updates });
          },
        };
      },
    };
  },
  async runTransaction(callback) {
    const writes = [];
    const transaction = {
      async get(ref) {
        return snapshot(
          ref.id,
          collections[ref.collectionName].get(ref.id)
        );
      },
      set(ref, value) {
        writes.push({ kind: "set", ref, value });
      },
      update(ref, value) {
        writes.push({ kind: "update", ref, value });
      },
    };
    await callback(transaction);
    for (const write of writes) {
      const current =
        collections[write.ref.collectionName].get(write.ref.id) || {};
      collections[write.ref.collectionName].set(
        write.ref.id,
        write.kind === "set"
          ? { ...write.value }
          : { ...current, ...write.value }
      );
    }
  },
};

const firebasePath = require.resolve("../config/firebase");
require.cache[firebasePath] = {
  id: firebasePath,
  filename: firebasePath,
  loaded: true,
  exports: {
    admin: {
      firestore: {
        FieldValue: { serverTimestamp: () => new Date("2026-12-08T00:00:00Z") },
      },
    },
    getDb: () => db,
    getAuth: () => ({
      async verifyIdToken(token) {
        const users = {
          "token-lost": {
            uid: "lost-owner",
            email: "lost@example.test",
            email_verified: true,
          },
          "token-found": {
            uid: "found-owner",
            email: "found@example.test",
            email_verified: true,
          },
          "token-outsider": {
            uid: "outsider",
            email: "outsider@example.test",
            email_verified: true,
          },
        };
        if (!users[token]) {
          throw new Error("Invalid test token.");
        }
        return users[token];
      },
    }),
  },
};

const actualVisionAgent = require("../agents/visionAgent");
let questionGenerationCount = 0;
require.cache[require.resolve("../agents/visionAgent")].exports = {
  ...actualVisionAgent,
  async generateVerificationQuestions() {
    questionGenerationCount += 1;
    return {
      questions: [
        "What unique detail is not visible in the public photo?",
        "Was anything attached to the item? Describe it without personal numbers.",
      ],
      aiGenerated: true,
    };
  },
};

const express = require("express");
const verificationRoutes = require("../routes/verificationRoutes");
const { scoreReportMatch } = require("../services/reportService");
const { errorHandler, notFoundHandler } = require("../middleware/errorMiddleware");
const app = express();
app.use(express.json());
app.use("/api/verifications", verificationRoutes);
app.use(notFoundHandler);
app.use(errorHandler);

let server;
let baseUrl;
before(async () => {
  server = await new Promise((resolve) => {
    const listeningServer = app.listen(0, "127.0.0.1", () =>
      resolve(listeningServer)
    );
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/verifications`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function seedReports() {
  const analysis = {
    itemCategory: "Wallet",
    itemName: "Black leather wallet",
    colours: { primary: "black", secondary: ["brown"] },
    shape: "bifold",
    material: "leather",
    accessories: ["small keychain"],
  };
  collections.reports.clear();
  collections.verifications.clear();
  collections.reports.set("lost-1", {
    id: "lost-1",
    type: "lost",
    status: "open",
    reporterId: "lost-owner",
    reporterEmail: "lost@example.test",
    title: "Black leather wallet",
    visionAnalysis: analysis,
  });
  collections.reports.set("found-1", {
    id: "found-1",
    type: "found",
    status: "open",
    reporterId: "found-owner",
    reporterEmail: "found@example.test",
    title: "Black leather wallet",
    visionAnalysis: analysis,
  });
  questionGenerationCount = 0;
}

async function request(path, { token = "token-found", method = "GET", body } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("verification questions, answers, and decisions are restricted to report owners", async () => {
  seedReports();

  const start = await request("", {
    method: "POST",
    body: { lostReportId: "lost-1", foundReportId: "found-1" },
  });
  assert.equal(start.status, 200);
  const started = (await start.json()).data;
  assert.equal(started.role, "foundOwner");
  assert.equal(started.status, "awaiting_questions");

  const duplicate = await request("", {
    token: "token-lost",
    method: "POST",
    body: { lostReportId: "lost-1", foundReportId: "found-1" },
  });
  assert.equal((await duplicate.json()).data.id, started.id);
  assert.equal(collections.verifications.size, 1);

  const forbiddenRead = await request(`/${started.id}`, {
    token: "token-outsider",
  });
  assert.equal(forbiddenRead.status, 403);

  const generated = await request(`/${started.id}/questions`, {
    method: "POST",
    body: {},
  });
  assert.equal(generated.status, 200);
  assert.equal((await generated.json()).data.questions.length, 2);
  assert.equal(questionGenerationCount, 1);

  const duplicateQuestions = await request(`/${started.id}/questions`, {
    method: "POST",
    body: {},
  });
  assert.equal((await duplicateQuestions.json()).data.questions.length, 2);
  assert.equal(questionGenerationCount, 1);

  const foundCannotAnswer = await request(
    `/${started.id}/answers/question-1`,
    { method: "PUT", body: { answer: "brown stitching" } }
  );
  assert.equal(foundCannotAnswer.status, 403);

  const lostView = await request(`/${started.id}`, { token: "token-lost" });
  const lostCase = (await lostView.json()).data;
  assert.equal(lostCase.role, "lostOwner");
  assert.equal(lostCase.contacts, null);
  assert.equal("lostOwnerUid" in lostCase, false);
});

test("potential matching weighs report descriptions, dates, and locations", () => {
  const lost = {
    title: "Blue canvas backpack",
    description: "Found last beside the central library entrance.",
    location: "Central Library",
    eventDate: "2026-12-07",
  };
  const found = {
    title: "Blue canvas backpack",
    description: "A blue canvas backpack was found at the library entrance.",
    location: "Central Library",
    eventDate: "2026-12-08",
  };
  const withContext = scoreReportMatch(lost, found).score;
  const withoutDate = scoreReportMatch(
    { ...lost, eventDate: null },
    { ...found, eventDate: null }
  ).score;
  const withoutDescription = scoreReportMatch(
    { ...lost, description: "" },
    { ...found, description: "" }
  ).score;

  assert.ok(withContext > withoutDate);
  assert.ok(withContext > withoutDescription);
});

test("contact details remain private until the finder verifies and both owners consent", async () => {
  seedReports();
  const start = await request("", {
    method: "POST",
    body: { lostReportId: "lost-1", foundReportId: "found-1" },
  });
  const caseId = (await start.json()).data.id;
  await request(`/${caseId}/questions`, { method: "POST", body: {} });

  const privateContactAnswer = await request(
    `/${caseId}/answers/question-1`,
    {
      token: "token-lost",
      method: "PUT",
      body: { answer: "Email me at lost@example.test" },
    }
  );
  assert.equal(privateContactAnswer.status, 400);

  for (const questionId of ["question-1", "question-2"]) {
    const answer = await request(`/${caseId}/answers/${questionId}`, {
      token: "token-lost",
      method: "PUT",
      body: { answer: "A small hand-drawn star on the inside." },
    });
    assert.equal(answer.status, 200);
  }

  const earlyConsent = await request(`/${caseId}/contact`, {
    method: "PATCH",
    body: { consent: true, phone: "+1 555 123 4567" },
  });
  assert.equal(earlyConsent.status, 409);

  const review = await request(`/${caseId}/review`, {
    method: "PATCH",
    body: { decision: "verified" },
  });
  assert.equal(review.status, 200);

  const firstConsent = await request(`/${caseId}/contact`, {
    method: "PATCH",
    body: { consent: true, phone: "+1 555 123 4567" },
  });
  assert.equal((await firstConsent.json()).data.contacts, null);

  const secondConsent = await request(`/${caseId}/contact`, {
    token: "token-lost",
    method: "PATCH",
    body: { consent: true },
  });
  const shared = (await secondConsent.json()).data;
  assert.equal(shared.contacts.foundOwner.phone, "+1 555 123 4567");
  assert.equal(shared.contacts.lostOwner.email, "lost@example.test");

  const withdrawn = await request(`/${caseId}/contact`, {
    method: "PATCH",
    body: { consent: false },
  });
  assert.equal((await withdrawn.json()).data.contacts, null);
});
