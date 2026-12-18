import { describe, expect, it } from "vitest";

import {
  connectSourcesFromEnv,
  cspMeta,
  securityHeaders,
} from "../../../config/security-headers";
import {
  headersFile,
  hostFilesPlugin,
  NAVIGATION_FALLBACK_DENYLIST,
} from "../../../deploy/website/host-files";
import { ROUTES } from "../../../src/app/routes";

/** Read a `_headers` file back into its rules: path to header map. */
function parseHeadersFile(text: string): Map<string, Record<string, string>> {
  const rules = new Map<string, Record<string, string>>();
  let current: Record<string, string> | undefined;
  for (const line of text.split("\n")) {
    if (line === "" || line.startsWith("#")) {
      continue;
    }
    if (!line.startsWith(" ")) {
      current = {};
      rules.set(line, current);
      continue;
    }
    const separator = line.indexOf(":");
    if (current === undefined || separator < 0) {
      throw new Error(`Not a header line: ${line}`);
    }
    current[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return rules;
}

// The Railway Website's build variables (ADR-0020): the API is on its own
// origin, and the Creekmasons Clerk instance is the only other one.
const DEPLOYED_ENV = {
  VITE_API_ORIGIN: "https://api.warmly.geoffe-gallinger.com",
  VITE_CLERK_FRONTEND_API: "https://clerk.geoffe-gallinger.com",
};

// SEC-007: the production host sends exactly the headers the preview server
// and the E2E suite are held to, because both come from one definition.
describe("the Website's headers file (SEC-007, ADR-0020)", () => {
  it("sends exactly the security headers of config/security-headers.ts on every path", () => {
    const expected = securityHeaders(connectSourcesFromEnv(DEPLOYED_ENV));

    const rules = parseHeadersFile(headersFile(expected));

    expect([...rules.keys()]).toEqual(["/*"]);
    expect(rules.get("/*")).toEqual(expected);
  });

  it("lets the app connect to itself, the API's origin, Clerk and the two AI providers, and nothing else", () => {
    const headers = securityHeaders(connectSourcesFromEnv(DEPLOYED_ENV));

    const policy = parseHeadersFile(headersFile(headers)).get("/*")?.[
      "Content-Security-Policy"
    ];

    expect(policy).toContain(
      "connect-src 'self' https://api.warmly.geoffe-gallinger.com https://clerk.geoffe-gallinger.com https://api.openai.com https://api.anthropic.com;",
    );
    expect(policy).toContain("frame-ancestors 'none'");
  });

  it("matches the policy the build puts in index.html, plus the header-only directive", () => {
    const sources = connectSourcesFromEnv(DEPLOYED_ENV);

    const policy = parseHeadersFile(headersFile(securityHeaders(sources))).get(
      "/*",
    )?.["Content-Security-Policy"];

    expect(policy).toBe(`${cspMeta(sources)}; frame-ancestors 'none'`);
  });

  it.each([
    ["a line break in a value", { "X-Test": "a\nb" }],
    ["a carriage return in a value", { "X-Test": "a\rb" }],
    ["a line break in a name", { "X-\nTest": "a" }],
    ["a colon in a name", { "X-Test:": "a" }],
    ["an empty name", { "": "a" }],
  ])("refuses %s, which would add a rule of its own", (_case, headers) => {
    expect(() => headersFile(headers)).toThrow(/header/);
  });
});

describe("the build plugin that writes it", () => {
  const headers = { "X-Content-Type-Options": "nosniff" };

  it("runs only for a production build, never for the e2e build with its doubles", () => {
    const apply = hostFilesPlugin(headers).apply;
    if (typeof apply !== "function") {
      throw new TypeError("apply must decide by mode");
    }

    const decide = (command: "build" | "serve", mode: string) =>
      apply({}, { command, mode, isPreview: false, isSsrBuild: false });

    expect(decide("build", "production")).toBe(true);
    expect(decide("build", "e2e")).toBe(false);
    expect(decide("build", "development")).toBe(false);
    expect(decide("serve", "production")).toBe(false);
  });

  it("emits the headers file as it is rendered, and nothing else", () => {
    const emitted: { fileName: string; source: string }[] = [];
    const generate = hostFilesPlugin(headers).generateBundle;
    if (typeof generate !== "function") {
      throw new TypeError("generateBundle must be a function");
    }

    generate.call(
      {
        emitFile(file: { fileName: string; source: string }) {
          emitted.push({ fileName: file.fileName, source: file.source });
          return file.fileName;
        },
      } as never,
      {} as never,
      {} as never,
      false,
    );

    expect(emitted).toEqual([
      { fileName: "_headers", source: headersFile(headers) },
    ]);
  });
});

describe("what the service worker leaves to the Website", () => {
  const denied = (path: string) =>
    NAVIGATION_FALLBACK_DENYLIST.some((pattern) => pattern.test(path));

  it("still answers every app route with the app, whatever its IDs", () => {
    const paths = ROUTES.map((route) =>
      route.path.replaceAll(
        /:[A-Za-z]+/g,
        "3f2b8c1e-7a9d-4e5f-8b6a-1c2d3e4f5a6b",
      ),
    );

    expect(paths.length).toBeGreaterThan(10);
    expect(paths.filter(denied)).toEqual([]);
  });

  it.each([
    "/icon-512.png",
    "/manifest.webmanifest",
    "/sw.js",
    "/assets/index-abc123.js",
    "/.well-known/security.txt",
    "/.well-known/change-password",
  ])("lets %s through to the Website", (path) => {
    expect(denied(path)).toBe(true);
  });
});
