import { describe, expect, it } from "vitest";

import {
  connectSourcesFromEnv,
  cspMeta,
  securityHeaders,
} from "../../../config/security-headers";
import {
  API_ROUTE,
  headersFile,
  hostFilesPlugin,
  routesFile,
} from "../../../deploy/pages/host-files";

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

const DEPLOYED_ENV = {
  VITE_SUPABASE_URL: "https://abcdefgh.supabase.co",
  VITE_API_ORIGIN: "https://warmly.geoffe-gallinger.com",
};

// SEC-007: the production host sends exactly the headers the preview server
// and the E2E suite are held to, because both come from one definition.
describe("the static host's headers file (SEC-007)", () => {
  it("sends exactly the security headers of config/security-headers.ts on every path", () => {
    const sources = connectSourcesFromEnv(DEPLOYED_ENV);
    const expected = securityHeaders(sources);

    const rules = parseHeadersFile(headersFile(expected));

    expect([...rules.keys()]).toEqual(["/*"]);
    expect(rules.get("/*")).toEqual(expected);
  });

  it("allows the API through the app's own origin and the auth server only", () => {
    const headers = securityHeaders(connectSourcesFromEnv(DEPLOYED_ENV));

    const policy = parseHeadersFile(headersFile(headers)).get("/*")?.[
      "Content-Security-Policy"
    ];

    expect(policy).toContain(
      "connect-src 'self' https://warmly.geoffe-gallinger.com https://abcdefgh.supabase.co;",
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
    ["a line break in a name", { "X-\nTest": "a" }],
    ["a colon in a name", { "X-Test:": "a" }],
    ["an empty name", { "": "a" }],
  ])("refuses %s, which would add a rule of its own", (_case, headers) => {
    expect(() => headersFile(headers)).toThrow(/header/);
  });

  it("refuses a line longer than the host reads, instead of having it cut", () => {
    expect(() => headersFile({ "X-Long": "a".repeat(2_000) })).toThrow(
      /2000 characters/,
    );
  });
});

describe("the routes that reach the API (ADR-0011)", () => {
  it("sends /v1/ and nothing else to the API proxy", () => {
    expect(JSON.parse(routesFile())).toEqual({
      version: 1,
      include: [API_ROUTE],
      exclude: [],
    });
    expect(API_ROUTE).toBe("/v1/*");
  });
});

describe("the build plugin that writes both files", () => {
  const headers = { "X-Content-Type-Options": "nosniff" };

  it("runs only for a production build, never for the e2e build with its doubles", () => {
    const plugin = hostFilesPlugin(headers);
    const apply = plugin.apply;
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

  it("emits the headers and routes files as they are rendered", () => {
    const emitted: { fileName: string; source: string }[] = [];
    const plugin = hostFilesPlugin(headers);
    const generate = plugin.generateBundle;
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
      { fileName: "_routes.json", source: routesFile() },
    ]);
  });
});
