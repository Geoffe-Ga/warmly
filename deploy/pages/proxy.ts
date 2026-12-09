/**
 * Forwards the app's own `/v1/*` requests to the Warmly API on Fly.io
 * (ADR-0011). The browser then calls the API on the app's origin: the
 * Content Security Policy's `connect-src 'self'` covers it and the API needs
 * no CORS.
 *
 * The proxy reads nothing it forwards. The body is ciphertext and is passed
 * byte for byte, because the device signature covers it (ADR-0005). Only the
 * headers the API checks go on: cookies, client addresses and everything
 * else the browser or Cloudflare adds are dropped. The API's answer comes
 * back unchanged, with the API's own security headers.
 */

/** The variables the Pages project gives the function. */
export interface ProxyEnv {
  /** The API's origin, such as `https://warmly-api.fly.dev`. */
  readonly WARMLY_API_UPSTREAM?: string;
}

const API_PATH = "/v1/";
// The same shape `config/security-headers.ts` accepts for an origin: https,
// a literal host name, an optional port, and nothing after it.
const HTTPS_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/;
const FORWARDED_HEADERS = new Set(["accept", "authorization", "content-type"]);
const FORWARDED_PREFIX = "warmly-";
const BODILESS_METHODS = new Set(["GET", "HEAD"]);

function problem(status: number, title: string, code: string): Response {
  return new Response(JSON.stringify({ title, status, code }), {
    status,
    headers: {
      "Content-Type": "application/problem+json",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Where a request goes on the API: the upstream origin with the request's
 * path and query. The request's own host, port and fragment are ignored.
 *
 * @param requestUrl - The URL the browser asked for.
 * @param upstream - The API's origin.
 * @returns The absolute upstream URL.
 */
export function upstreamUrl(requestUrl: URL, upstream: string): string {
  return `${upstream}${requestUrl.pathname}${requestUrl.search}`;
}

function forwardedHeaders(headers: Headers): Headers {
  const forwarded = new Headers();
  for (const [name, value] of headers) {
    if (FORWARDED_HEADERS.has(name) || name.startsWith(FORWARDED_PREFIX)) {
      forwarded.set(name, value);
    }
  }
  return forwarded;
}

/**
 * Forward one request to the API.
 *
 * @param request - The browser's request.
 * @param env - The Pages project's variables.
 * @param fetchFn - The network function. Injected so tests never touch the
 *   network.
 * @returns The API's response; a 404 problem for a path outside `/v1/`; a
 *   503 `service.not_ready` problem, saying nothing more, when the upstream
 *   is not configured as an https origin or cannot be reached.
 */
export async function proxyToApi(
  request: Request,
  env: ProxyEnv,
  fetchFn: typeof fetch,
): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(API_PATH)) {
    return problem(404, "Not found", "request.not_found");
  }
  const upstream = env.WARMLY_API_UPSTREAM ?? "";
  if (!HTTPS_ORIGIN.test(upstream)) {
    return problem(503, "Service not ready", "service.not_ready");
  }
  const body = BODILESS_METHODS.has(request.method)
    ? undefined
    : await request.arrayBuffer();
  try {
    return await fetchFn(upstreamUrl(url, upstream), {
      method: request.method,
      headers: forwardedHeaders(request.headers),
      ...(body === undefined ? {} : { body }),
      redirect: "manual",
    });
  } catch {
    // The error can name hosts and addresses; the browser is told nothing.
    return problem(503, "Service not ready", "service.not_ready");
  }
}
