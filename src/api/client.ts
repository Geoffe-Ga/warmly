/**
 * The one place the app talks to the Warmly API (ADR-0005).
 *
 * Every request carries the session token. Every request except the few a
 * device must make before it is registered is also signed by this device's
 * key. Nothing here ever sends plaintext: callers pass ciphertext and opaque
 * identifiers only.
 */
import type { AuthSession } from "../auth/auth-client";
import { utf8 } from "../crypto/encoding";
import type { DeviceIdentity } from "../devices/identity";
import { newNonce, signingMessage } from "../devices/signing";

/** Why an API call failed, in terms the UI can explain. */
export type ApiErrorCode =
  | "offline"
  | "signed_out"
  | "device_not_authorized"
  | "device_revoked"
  | "reauthentication_required"
  | "clock_wrong"
  | "plan_required"
  | "unexpected";

/** A failed API call. Carries a code only, never the server's text. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode) {
    super(`The Warmly API call failed: ${code}`);
    this.name = "ApiError";
    this.code = code;
  }
}

/** A request for {@link ApiClient.send}. */
export interface ApiRequest {
  readonly method: "GET" | "POST" | "PUT" | "PATCH";
  /** Path and query, starting with `/v1/`. */
  readonly path: string;
  /** A JSON-serialisable body, if the request has one. */
  readonly body?: unknown;
  /**
   * The identity that signs the request, or `undefined` for the few requests
   * a device makes before it is registered.
   */
  readonly signedBy: DeviceIdentity | undefined;
  /**
   * Extra request headers with fixed values, such as a protocol version.
   * Never anything private: headers are not encrypted by the app. A header
   * the client sets itself (the token, the signature, the content type) may
   * not be given here: the request is refused before anything is sent.
   */
  readonly headers?: Readonly<Record<string, string>>;
}

/** Headers only the client itself may set. Compared in lower case. */
const OWN_HEADERS: ReadonlySet<string> = new Set([
  "accept",
  "authorization",
  "content-type",
  "cookie",
  "warmly-device",
  "warmly-timestamp",
  "warmly-nonce",
  "warmly-signature",
]);

/** Refuse extra headers that would stand in for the client's own. */
function checkExtraHeaders(
  headers: ApiRequest["headers"],
  signature: Readonly<Record<string, string>>,
): void {
  // The signing headers are read from the signature itself, so a header
  // added to it later is covered without anyone remembering this list.
  const own = new Set([
    ...OWN_HEADERS,
    ...Object.keys(signature).map((name) => name.toLowerCase()),
  ]);
  for (const name of Object.keys(headers ?? {})) {
    if (own.has(name.toLowerCase())) {
      throw new TypeError("A request may not set the API client's own headers");
    }
  }
}

const DEVICE_ERRORS: Readonly<Record<string, ApiErrorCode>> = {
  "device.stale_request": "clock_wrong",
  "device.revoked": "device_revoked",
};

/** The code a Creekmasons account without Warmly in its plan is refused with. */
const PLAN_REQUIRED = "billing.plan_required";

/**
 * The problem code of a refusal, or empty when the body has none.
 *
 * @param response - The response; its body is consumed.
 */
async function problemCode(response: Response): Promise<string> {
  try {
    const problem: unknown = await response.json();
    if (
      typeof problem === "object" &&
      problem !== null &&
      "code" in problem &&
      typeof problem.code === "string"
    ) {
      return problem.code;
    }
  } catch {
    // A refusal without a readable body still has its status.
  }
  return "";
}

async function refusal(response: Response): Promise<ApiError> {
  const code = await problemCode(response);
  if (code.startsWith("device.")) {
    return new ApiError(DEVICE_ERRORS[code] ?? "device_not_authorized");
  }
  return new ApiError("signed_out");
}

/** Sends requests to the Warmly API. */
export class ApiClient {
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #now: () => number;
  readonly #onDeviceRevoked: () => void;
  readonly #onPlanRequired: () => void;

  /**
   * @param baseUrl - Origin of the Warmly API; empty for the app's own origin.
   * @param fetchFn - The network function. Injected so tests never touch the
   *   network.
   * @param now - Milliseconds since the epoch; tests pass their own.
   * @param onDeviceRevoked - Called when the server refuses this device as
   *   revoked, whichever request found out.
   * @param onPlanRequired - Called when the server refuses a Creekmasons
   *   account whose plan does not include Warmly (ADR-0018).
   */
  constructor(
    baseUrl: string,
    fetchFn: typeof fetch,
    now: () => number = () => Date.now(),
    onDeviceRevoked: () => void = () => undefined,
    onPlanRequired: () => void = () => undefined,
  ) {
    this.#baseUrl = baseUrl.replace(/\/+$/, "");
    this.#fetch = fetchFn;
    this.#now = now;
    this.#onDeviceRevoked = onDeviceRevoked;
    this.#onPlanRequired = onPlanRequired;
  }

  async #signature(
    request: ApiRequest,
    body: Uint8Array<ArrayBuffer>,
  ): Promise<Record<string, string>> {
    const identity = request.signedBy;
    if (identity === undefined) {
      return {};
    }
    const timestamp = Math.floor(this.#now() / 1000);
    const nonce = newNonce();
    const message = await signingMessage({
      method: request.method,
      target: request.path,
      body,
      deviceId: identity.deviceId,
      timestamp,
      nonce,
    });
    return {
      "Warmly-Device": identity.deviceId,
      "Warmly-Timestamp": String(timestamp),
      "Warmly-Nonce": nonce,
      "Warmly-Signature": await identity.sign(message),
    };
  }

  /**
   * Send a request.
   *
   * @param session - The signed-in session.
   * @param request - What to send.
   * @returns The response, for any status other than 401 and the plan's
   *   403. The caller decides what each status means.
   * @throws ApiError `offline` if the server could not be reached or the
   *   session has no token because its provider could not be reached,
   *   `signed_out` if the provider refused a token or for a 401,
   *   `device_not_authorized`,
   *   `device_revoked` or `clock_wrong` for a 401, and `plan_required` for
   *   a 403 `billing.plan_required`.
   */
  async send(session: AuthSession, request: ApiRequest): Promise<Response> {
    // A session whose provider gave no token sends nothing: the request
    // would only be refused. If the provider could not be reached, that is
    // offline. If it answered and refused, waiting will not help, so it
    // must not look offline: the person has to sign in again.
    if (session.accessToken === "") {
      throw new ApiError(
        session.tokenRefused === true ? "signed_out" : "offline",
      );
    }
    // Checked before anything is signed, against the fixed names.
    checkExtraHeaders(request.headers, {});
    const hasBody = request.body !== undefined;
    // Serialised once: the bytes that are signed are the bytes that are sent.
    const body = utf8(hasBody ? JSON.stringify(request.body) : "");
    const signature = await this.#signature(request, body);
    // And again against whatever this request's signature turned out to use.
    checkExtraHeaders(request.headers, signature);
    let response: Response;
    try {
      response = await this.#fetch(this.#baseUrl + request.path, {
        method: request.method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${session.accessToken}`,
          ...(hasBody ? { "Content-Type": "application/json" } : {}),
          ...request.headers,
          ...signature,
        },
        ...(hasBody ? { body } : {}),
        // The token and the signature are the only credentials.
        credentials: "omit",
        cache: "no-store",
      });
    } catch {
      throw new ApiError("offline");
    }
    if (response.status === 401) {
      const error = await refusal(response);
      if (error.code === "device_revoked") {
        // Handled in one place, whichever screen made the request.
        this.#onDeviceRevoked();
      }
      throw error;
    }
    if (
      response.status === 403 &&
      (await problemCode(response.clone())) === PLAN_REQUIRED
    ) {
      // Handled in one place too: the app says so once, not per screen.
      this.#onPlanRequired();
      throw new ApiError("plan_required");
    }
    return response;
  }
}
