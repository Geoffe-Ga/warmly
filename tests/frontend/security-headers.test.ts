import { describe, expect, it } from "vitest";

import {
  AI_PROVIDER_ORIGINS,
  connectSourcesFromEnv,
  cspDirectives,
  cspHeader,
  cspMeta,
  securityHeaders,
} from "../../config/security-headers";
import { PROVIDERS } from "../../src/ai/config";

describe("Content Security Policy (SEC-007)", () => {
  it("denies everything by default and allows only same-origin code", () => {
    expect(cspHeader()).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; " +
        "img-src 'self'; font-src 'self'; manifest-src 'self'; " +
        "worker-src 'self'; connect-src 'self' https://api.openai.com " +
        "https://api.anthropic.com; form-action 'self'; " +
        "base-uri 'none'; frame-ancestors 'none'",
    );
  });

  it("allows exactly the AI providers the app can call, and no other (ADR-0007)", () => {
    expect([...AI_PROVIDER_ORIGINS].sort()).toEqual(
      Object.values(PROVIDERS)
        .map((provider) => provider.origin)
        .sort(),
    );
  });

  it("never allows inline code, eval or wildcards", () => {
    const policy = cspHeader({
      apiOrigin: "https://api.warmly.example",
      clerkOrigin: "https://clerk.warmly.example",
    });

    expect(policy).not.toMatch(/unsafe-inline|unsafe-eval|\*|data:|blob:/);
  });

  it("adds only the configured origins and the two AI providers to connect-src (ADR-0007)", () => {
    const directives = cspDirectives({
      apiOrigin: "https://api.warmly.example",
      clerkOrigin: "https://clerk.warmly.example",
    });

    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://api.warmly.example",
      "https://clerk.warmly.example",
      ...AI_PROVIDER_ORIGINS,
    ]);
  });

  it.each([
    "http://api.warmly.example",
    "https://api.warmly.example/v1",
    "https://*.warmly.example",
    "api.warmly.example",
    "'unsafe-inline'",
  ])("rejects %j as a connect source", (origin) => {
    expect(() => cspHeader({ apiOrigin: origin })).toThrow(/https origins/);
  });

  it("omits header-only directives from the meta-tag policy", () => {
    expect(cspMeta()).not.toContain("frame-ancestors");
    expect(cspMeta()).toContain("default-src 'none'");
    expect(`${cspMeta()}; frame-ancestors 'none'`).toBe(cspHeader());
  });
});

describe("securityHeaders", () => {
  it("includes the policy and the standard hardening headers", () => {
    expect(securityHeaders()).toEqual({
      "Content-Security-Policy": cspHeader(),
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Permissions-Policy":
        "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
      "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
    });
  });
});

describe("connect sources from the build environment", () => {
  it("allows nothing extra when nothing is configured", () => {
    expect(connectSourcesFromEnv({})).toEqual({});
    expect(
      connectSourcesFromEnv({
        VITE_API_ORIGIN: "",
        VITE_CLERK_FRONTEND_API: "",
      }),
    ).toEqual({});
  });

  it("allows exactly the origins of the configured API and Clerk instance", () => {
    const sources = connectSourcesFromEnv({
      VITE_CLERK_FRONTEND_API: "https://clerk.warmly.example/some/path?x=1",
      VITE_API_ORIGIN: "https://api.warmly.example",
    });

    expect(sources).toEqual({
      apiOrigin: "https://api.warmly.example",
      clerkOrigin: "https://clerk.warmly.example",
    });
    expect(cspDirectives(sources).get("connect-src")).toEqual([
      "'self'",
      "https://api.warmly.example",
      "https://clerk.warmly.example",
      ...AI_PROVIDER_ORIGINS,
    ]);
  });

  it("ignores a sign-in service other than Creekmasons (ADR-0019)", () => {
    expect(
      connectSourcesFromEnv({ VITE_SUPABASE_URL: "https://auth.example" }),
    ).toEqual({});
  });
});

describe("the Creekmasons Clerk instance (ADR-0018)", () => {
  it("adds the Clerk Frontend API to connect-src, and nothing to script-src", () => {
    const sources = connectSourcesFromEnv({
      VITE_CLERK_FRONTEND_API: "https://clerk.warmly.example",
    });

    expect(sources).toEqual({ clerkOrigin: "https://clerk.warmly.example" });
    const directives = cspDirectives(sources);
    expect(directives.get("connect-src")).toEqual([
      "'self'",
      "https://clerk.warmly.example",
      ...AI_PROVIDER_ORIGINS,
    ]);
    expect(directives.get("script-src")).toEqual(["'self'"]);
    expect(directives.get("style-src")).toEqual(["'self'"]);
    expect(cspHeader(sources)).not.toMatch(
      /unsafe-inline|unsafe-eval|\*|data:|blob:/,
    );
  });

  it("allows exactly the origin, whatever path the variable carries", () => {
    expect(
      connectSourcesFromEnv({
        VITE_CLERK_FRONTEND_API: "https://clerk.warmly.example/v1?x=1",
      }),
    ).toEqual({ clerkOrigin: "https://clerk.warmly.example" });
  });

  it("refuses a plain-http Clerk host", () => {
    const sources = connectSourcesFromEnv({
      VITE_CLERK_FRONTEND_API: "http://clerk.warmly.example",
    });
    expect(() => cspHeader(sources)).toThrow(/https origins/);
  });

  it("refuses a value that is not a URL", () => {
    expect(() =>
      connectSourcesFromEnv({ VITE_CLERK_FRONTEND_API: "clerk" }),
    ).toThrow(TypeError);
  });

  it("allows nothing extra when it is empty", () => {
    expect(connectSourcesFromEnv({ VITE_CLERK_FRONTEND_API: "" })).toEqual({});
  });
});
