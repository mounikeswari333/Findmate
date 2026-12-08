const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");

const collections = {
  reports: new Map(),
  notifications: new Map(),
};
const storageFiles = new Map();
let storageUnavailable = false;
let reportCounter = 0;

function createSnapshot(id, data) {
  return {
    id,
    exists: Boolean(data),
    data: () => (data ? { ...data } : undefined),
  };
}

function getCollection(name) {
  const collection = {
    doc(id) {
      const docId = id || `report-${++reportCounter}`;
      const ref = {
        id: docId,
        get: async () => createSnapshot(docId, collections[name].get(docId)),
        update: async (updates) => {
          const current = collections[name].get(docId);
          collections[name].set(docId, { ...current, ...updates });
        },
      };
      return ref;
    },
    where(field, operator, value) {
      const filters = [[field, operator, value]];
      const query = {
        where(nextField, nextOperator, nextValue) {
          filters.push([nextField, nextOperator, nextValue]);
          return query;
        },
        async get() {
          const docs = [...collections[name].entries()]
            .filter(([, data]) =>
              filters.every(([key, comparison, expected]) => {
                if (comparison !== "==") {
                  throw new Error(`Unsupported test query operator: ${comparison}`);
                }
                return data[key] === expected;
              })
            )
            .map(([id, data]) => ({
              id,
              data: () => ({ ...data }),
            }));
          return { docs, empty: docs.length === 0 };
        },
      };
      return query;
    },
  };

  return collection;
}

const db = {
  collection: getCollection,
  async runTransaction(callback) {
    const writes = [];
    const transaction = {
      async get(ref) {
        const collectionName = [...Object.keys(collections)].find((name) =>
          collections[name].has(ref.id)
        );
        const data = collectionName
          ? collections[collectionName].get(ref.id)
          : undefined;
        return createSnapshot(ref.id, data);
      },
      set(ref, data) {
        writes.push([ref, data]);
      },
    };
    await callback(transaction);
    for (const [ref, data] of writes) {
      const collectionName = Object.keys(collections).find((name) =>
        collections[name].has(ref.id)
      );
      if (collectionName) {
        collections[collectionName].set(ref.id, { ...data });
      } else {
        const isNotification = ref.id.length === 64;
        collections[isNotification ? "notifications" : "reports"].set(
          ref.id,
          { ...data }
        );
      }
    }
  },
};

const configPath = require.resolve("../config/firebase");
require.cache[configPath] = {
  id: configPath,
  filename: configPath,
  loaded: true,
  exports: {
    admin: {
      firestore: {
        FieldValue: {
          serverTimestamp: () => new Date("2026-12-08T00:00:00.000Z"),
        },
      },
    },
    getDb: () => db,
    getStorageBucket: () => ({
      file(name) {
        return {
          async save(buffer) {
            if (storageUnavailable) {
              const error = new Error("bucket not found");
              error.code = 404;
              throw error;
            }
            storageFiles.set(name, Buffer.from(buffer));
          },
          async download() {
            return [storageFiles.get(name)];
          },
          async delete() {
            storageFiles.delete(name);
          },
        };
      },
    }),
    getAuth: () => ({
      async verifyIdToken(token) {
        const users = {
          "token-new-owner": { uid: "new-owner", email: "new@example.test" },
          "token-existing-owner": {
            uid: "existing-owner",
            email: "existing@example.test",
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
require.cache[require.resolve("../agents/visionAgent")].exports = {
  ...actualVisionAgent,
  async analyzeItemImage() {
    throw new actualVisionAgent.VisionAgentError(
      "Image analysis is temporarily unavailable. Please try again later.",
      "GEMINI_TEMPORARILY_UNAVAILABLE",
      503
    );
  },
};

const express = require("express");
const reportRoutes = require("../routes/reportRoutes");
const notificationRoutes = require("../routes/notificationRoutes");
const verificationRoutes = require("../routes/verificationRoutes");
const {
  createMatchNotificationId,
} = require("../services/reportService");
const { errorHandler, notFoundHandler } = require("../middleware/errorMiddleware");

const app = express();
app.use(express.json());
app.use("/api/reports", reportRoutes);
app.use("/api/notifications", notificationRoutes);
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
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

function seedFoundReport() {
  collections.reports.set("found-existing", {
    id: "found-existing",
    type: "found",
    status: "open",
    reporterId: "existing-owner",
    reporterEmail: "private@example.test",
    title: "Black leather wallet",
    description: "Found near the library.",
    location: "Central Library",
    eventDate: "2026-12-07",
    hasImage: false,
    visionAnalysis: null,
    createdAt: new Date("2026-12-07T10:00:00.000Z"),
  });
}

async function postLostReport() {
  const form = new FormData();
  form.append("title", "Black leather wallet");
  form.append("location", "Central Library");
  form.append("eventDate", "2026-12-08");
  form.append("description", "Lost near the library.");
  form.append(
    "image",
    new Blob(
      [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      { type: "image/png" }
    ),
    "wallet.png"
  );

  return fetch(`${baseUrl}/api/reports/lost`, {
    method: "POST",
    headers: { Authorization: "Bearer token-new-owner" },
    body: form,
  });
}

test("authenticated lost report persists through Gemini outage and notifies both report owners", async () => {
  collections.reports.clear();
  collections.notifications.clear();
  storageFiles.clear();
  reportCounter = 0;
  seedFoundReport();
  collections.notifications.set("foreign-notification", {
    id: "foreign-notification",
    ownerUid: "another-user",
    isRead: false,
    matchedTitle: "Not for this user",
  });

  const response = await postLostReport();
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.equal(body.data.type, "lost");
  assert.equal(body.data.title, "Black leather wallet");
  assert.match(body.data.visionAnalysisError, /temporarily unavailable/i);
  assert.equal("visionAnalysis" in body.data, false);
  assert.equal(body.data.hasImage, true);
  assert.equal(collections.reports.size, 2);

  const imageResponse = await fetch(
    `${baseUrl}/api/reports/${body.data.id}/image`,
    { headers: { Authorization: "Bearer token-new-owner" } }
  );
  assert.equal(imageResponse.status, 200);
  assert.equal(imageResponse.headers.get("content-type"), "image/png");
  assert.equal(imageResponse.headers.get("x-content-type-options"), "nosniff");

  const existingOwnerResponse = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: "Bearer token-existing-owner" },
  });
  const existingOwnerBody = await existingOwnerResponse.json();
  assert.equal(existingOwnerBody.data.unreadCount, 1);
  assert.equal(existingOwnerBody.data.items.length, 1);
  assert.equal(existingOwnerBody.data.items[0].matchedTitle, "Black leather wallet");
  assert.equal(existingOwnerBody.data.items[0].matchedType, "lost");
  assert.equal(existingOwnerBody.data.items[0].matchedDate, "2026-12-08");
  assert.equal("ownerUid" in existingOwnerBody.data.items[0], false);
  assert.equal("reporterEmail" in existingOwnerBody.data.items[0], false);

  const newOwnerResponse = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: "Bearer token-new-owner" },
  });
  const newOwnerBody = await newOwnerResponse.json();
  assert.equal(newOwnerBody.data.unreadCount, 1);

  const notificationId = existingOwnerBody.data.items[0].id;
  const unauthorizedRead = await fetch(
    `${baseUrl}/api/notifications/${notificationId}/read`,
    {
      method: "PATCH",
      headers: {
        Authorization: "Bearer token-new-owner",
        "Content-Type": "application/json",
      },
      body: "{}",
    }
  );
  assert.equal(unauthorizedRead.status, 404);

  const markRead = await fetch(
    `${baseUrl}/api/notifications/${notificationId}/read`,
    {
      method: "PATCH",
      headers: {
        Authorization: "Bearer token-existing-owner",
        "Content-Type": "application/json",
      },
      body: "{}",
    }
  );
  assert.equal(markRead.status, 200);
  assert.equal((await markRead.json()).data.isRead, true);

  const afterRead = await fetch(`${baseUrl}/api/notifications`, {
    headers: { Authorization: "Bearer token-existing-owner" },
  });
  assert.equal((await afterRead.json()).data.unreadCount, 0);
});

test("duplicate match notification writes do not create or reset an existing notification", async () => {
  collections.reports.clear();
  collections.notifications.clear();
  reportCounter = 0;
  seedFoundReport();

  const duplicateId = createMatchNotificationId(
    "existing-owner",
    "found-existing",
    "report-1"
  );
  const originalReadAt = new Date("2026-12-08T01:00:00.000Z");
  collections.notifications.set(duplicateId, {
    id: duplicateId,
    ownerUid: "existing-owner",
    isRead: true,
    readAt: originalReadAt,
  });

  const response = await postLostReport();
  assert.equal(response.status, 201);
  assert.equal(collections.notifications.size, 2);
  assert.equal(collections.notifications.get(duplicateId).isRead, true);
  assert.equal(collections.notifications.get(duplicateId).readAt, originalReadAt);
});

test("a photo-storage outage does not block a valid lost report submission", async () => {
  collections.reports.clear();
  collections.notifications.clear();
  storageFiles.clear();
  reportCounter = 0;
  storageUnavailable = true;

  try {
    const response = await postLostReport();
    const body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.data.hasImage, false);
    assert.match(body.data.imageStorageError, /photo could not be stored/i);
    assert.equal(collections.reports.size, 1);
  } finally {
    storageUnavailable = false;
  }
});

test("found reports remain submittable and protected notification endpoints require Firebase tokens", async () => {
  collections.reports.clear();
  collections.notifications.clear();
  reportCounter = 0;

  const foundResponse = await fetch(`${baseUrl}/api/reports/found`, {
    method: "POST",
    headers: {
      Authorization: "Bearer token-new-owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      title: "Blue umbrella",
      description: "Found by the entrance.",
    }),
  });
  assert.equal(foundResponse.status, 201);
  assert.equal((await foundResponse.json()).data.type, "found");

  const unauthenticated = await fetch(`${baseUrl}/api/notifications`);
  assert.equal(unauthenticated.status, 401);
});
