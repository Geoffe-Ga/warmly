/**
 * The Pages Function for every `/v1/*` path: the same-origin proxy to the
 * Warmly API (ADR-0011). Cloudflare compiles this file when
 * `wrangler pages deploy` runs in `deploy/pages/`.
 */
import { proxyToApi, type ProxyEnv } from "../../proxy";

/** What Pages passes a function; only the parts the proxy uses. */
export interface FunctionContext {
  /** The browser's request. */
  readonly request: Request;
  /** The Pages project's variables. */
  readonly env: ProxyEnv;
}

/**
 * Answer a request for any method.
 *
 * @param context - The request and the project's variables.
 * @returns The API's response, or a problem from the proxy.
 */
export function onRequest(context: FunctionContext): Promise<Response> {
  return proxyToApi(context.request, context.env, (input, init) =>
    fetch(input, init),
  );
}
