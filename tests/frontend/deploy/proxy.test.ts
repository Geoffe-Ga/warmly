import { afterEach, describe, expect, it, vi } from "vitest";

import { onRequest } from "../../../deploy/pages/functions/v1/[[path]]";
import { proxyToApi, upstreamUrl } from "../../../deploy/pages/proxy";

const UPSTREAM = "https://warmly-api.fly.dev";
const APP = "https://warmly.geoffe-gallinger.com";

interface Sent {
  readonly url: string;
  readonly init: RequestInit;
}

/** A stand-in for the network that records what the proxy sent. */
function recorder(answer: Response = new Response("{}", { status: 200 })) {
  const sent: Sent[] = [];
  const fetchFn = (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), init: init ?? {} });
    return Promise.resolve(answer);
  };
  return { sent, fetchFn: fetchFn as typeof fetch };
}

function headerNames(init: RequestInit): string[] {
  return [...new Headers(init.headers).keys()].sort();
}

async function problemCode(response: Response): Promise<string> {
  const body = (await response.json()) as { code: string };
  return body.code;
}

// ADR-0011: the browser calls the API on its own origin, so `connect-src
// 'self'` holds and the API needs no CORS. The proxy forwards ciphertext
// and the credentials the API checks, and nothing else.
describe("the same-origin API proxy (ADR-0011)", () => {
  it("forwards a /v1/ request to the same path and query on the API", async () => {
    const { sent, fetchFn } = recorder();

    const response = await proxyToApi(
      new Request(`${APP}/v1/sync/changes?cursor=abc`),
      { WARMLY_API_UPSTREAM: UPSTREAM },
      fetchFn,
    );

    expect(response.status).toBe(200);
    expect(sent.map((each) => each.url)).toEqual([
      `${UPSTREAM}/v1/sync/changes?cursor=abc`,
    ]);
    expect(sent[0]?.init.method).toBe("GET");
    expect(sent[0]?.init.body).toBeUndefined();
    expect(sent[0]?.init.redirect).toBe("manual");
  });

  it("sends the body byte for byte, so the device signature still matches", async () => {
    const { sent, fetchFn } = recorder();
    const body = '{"operations":[{"ciphertext":"AAEC"}]}';

    await proxyToApi(
      new Request(`${APP}/v1/sync/operations`, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json" },
      }),
      { WARMLY_API_UPSTREAM: UPSTREAM },
      fetchFn,
    );

    const forwarded = sent[0]?.init.body;
    expect(forwarded).toBeInstanceOf(ArrayBuffer);
    expect(new TextDecoder().decode(forwarded as ArrayBuffer)).toBe(body);
    expect(sent[0]?.init.method).toBe("POST");
  });

  it("passes the token, the device signature and the sync version, and drops cookies and client details", async () => {
    const { sent, fetchFn } = recorder();

    await proxyToApi(
      new Request(`${APP}/v1/devices`, {
        headers: {
          Accept: "application/json",
          Authorization: "Bearer token",
          "Warmly-Device": "d1",
          "Warmly-Timestamp": "1",
          "Warmly-Nonce": "n",
          "Warmly-Signature": "s",
          "Warmly-Sync-Version": "1",
          Cookie: "session=elsewhere",
          "CF-Connecting-IP": "203.0.113.9",
          "X-Forwarded-For": "203.0.113.9",
          "User-Agent": "a browser",
        },
      }),
      { WARMLY_API_UPSTREAM: UPSTREAM },
      fetchFn,
    );

    expect(headerNames(sent[0]?.init ?? {})).toEqual([
      "accept",
      "authorization",
      "warmly-device",
      "warmly-nonce",
      "warmly-signature",
      "warmly-sync-version",
      "warmly-timestamp",
    ]);
  });

  it("returns the API's own answer, status and headers unchanged", async () => {
    const answer = new Response('{"code":"device.revoked"}', {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
    const { fetchFn } = recorder(answer);

    const response = await proxyToApi(
      new Request(`${APP}/v1/devices`),
      { WARMLY_API_UPSTREAM: UPSTREAM },
      fetchFn,
    );

    expect(response).toBe(answer);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["plain http", "http://warmly-api.fly.dev"],
    ["with a path", "https://warmly-api.fly.dev/v1"],
    ["with a trailing slash", "https://warmly-api.fly.dev/"],
    ["not a URL", "warmly-api.fly.dev"],
  ])(
    "answers 503 and sends nothing when the upstream is %s",
    async (_case, upstream) => {
      const { sent, fetchFn } = recorder();
      const env =
        upstream === undefined ? {} : { WARMLY_API_UPSTREAM: upstream };

      const response = await proxyToApi(
        new Request(`${APP}/v1/health`),
        env,
        fetchFn,
      );

      expect(response.status).toBe(503);
      expect(response.headers.get("Content-Type")).toBe(
        "application/problem+json",
      );
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await problemCode(response)).toBe("service.not_ready");
      expect(sent).toEqual([]);
    },
  );

  it.each(["/v1", "/v2/health", "/", "/v1x/health"])(
    "answers 404 for %s, which is not the API",
    async (path) => {
      const { sent, fetchFn } = recorder();

      const response = await proxyToApi(
        new Request(`${APP}${path}`),
        { WARMLY_API_UPSTREAM: UPSTREAM },
        fetchFn,
      );

      expect(response.status).toBe(404);
      expect(sent).toEqual([]);
    },
  );

  it("answers 503 without detail when the API cannot be reached", async () => {
    const fetchFn = (() =>
      Promise.reject(
        new TypeError("connect failed: 10.0.0.1"),
      )) as typeof fetch;

    const response = await proxyToApi(
      new Request(`${APP}/v1/health`),
      { WARMLY_API_UPSTREAM: UPSTREAM },
      fetchFn,
    );

    expect(response.status).toBe(503);
    const text = await response.text();
    expect(text).not.toContain("10.0.0.1");
    expect(JSON.parse(text)).toMatchObject({ code: "service.not_ready" });
  });

  it("builds the upstream address only from the path and query", () => {
    expect(
      upstreamUrl(
        new URL("https://evil.example:8443/v1/health?x=1#frag"),
        UPSTREAM,
      ),
    ).toBe(`${UPSTREAM}/v1/health?x=1`);
  });
});

describe("the Pages Function entry point", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hands the request and the project's variables to the proxy", async () => {
    const sent: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL) => {
      sent.push(String(input));
      return Promise.resolve(new Response("{}"));
    });

    const response = await onRequest({
      request: new Request(`${APP}/v1/health`),
      env: { WARMLY_API_UPSTREAM: UPSTREAM },
    });

    expect(response.status).toBe(200);
    expect(sent).toEqual([`${UPSTREAM}/v1/health`]);
  });
});
