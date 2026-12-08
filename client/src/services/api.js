import { auth } from "../firebase";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(message, status = 500, code = "API_ERROR", payload = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

/**
 * Sends an authenticated HTTP request to the FindMate Express backend.
 * Automatically acquires `auth.currentUser.getIdToken()` and sets
 * `Authorization: Bearer <token>`.
 *
 * Supports both JSON and FormData bodies; Content-Type is intentionally omitted
 * for FormData so the browser generates the multipart boundary automatically.
 *
 * @param {string} endpoint - Relative API path (e.g. "/api/reports/mine").
 * @param {RequestInit & { forceRefreshToken?: boolean, body?: unknown }} [options]
 * @returns {Promise<any>}
 */
export async function apiRequest(endpoint, options = {}) {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new ApiError(
      "You must be signed in to call protected FindMate APIs.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const {
    forceRefreshToken = false,
    headers: customHeaders = {},
    body,
    ...fetchOptions
  } = options;

  const idToken = await currentUser.getIdToken(forceRefreshToken);
  const headers = new Headers(customHeaders);
  headers.set("Authorization", `Bearer ${idToken}`);

  let requestBody = body;
  const isFormData =
    typeof FormData !== "undefined" && body instanceof FormData;

  if (isFormData) {
    // Let the browser set Content-Type with the multipart boundary.
    headers.delete("Content-Type");
  } else if (body !== undefined && body !== null) {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (typeof body !== "string") {
      requestBody = JSON.stringify(body);
    }
  }

  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;

  const response = await fetch(`${API_BASE_URL}${normalizedEndpoint}`, {
    ...fetchOptions,
    headers,
    body: requestBody,
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      `Request failed with status ${response.status}.`;
    const code = data?.error?.code || "HTTP_ERROR";
    throw new ApiError(message, response.status, code, data);
  }

  return data;
}

export function apiGet(endpoint, options = {}) {
  return apiRequest(endpoint, { ...options, method: "GET" });
}

export function apiPost(endpoint, body, options = {}) {
  return apiRequest(endpoint, { ...options, method: "POST", body });
}

export function apiPatch(endpoint, body, options = {}) {
  return apiRequest(endpoint, { ...options, method: "PATCH", body });
}

export async function apiGetBlob(endpoint) {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new ApiError(
      "You must be signed in to view report photos.",
      401,
      "UNAUTHENTICATED"
    );
  }

  const idToken = await currentUser.getIdToken();
  const normalizedEndpoint = endpoint.startsWith("/")
    ? endpoint
    : `/${endpoint}`;
  const response = await fetch(`${API_BASE_URL}${normalizedEndpoint}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}` },
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new ApiError(
      data?.error?.message || "This report photo could not be loaded.",
      response.status,
      data?.error?.code || "IMAGE_REQUEST_FAILED",
      data
    );
  }

  return response.blob();
}

/**
 * Calls the protected GET /api/reports/mine endpoint using the current user's
 * Firebase ID token.
 */
export function fetchMyReports() {
  return apiGet("/api/reports/mine");
}

export { API_BASE_URL };
