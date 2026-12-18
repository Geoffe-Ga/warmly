import { describe, expect, it } from "vitest";

/**
 * Who may import what in the AI layer (decision D-17, PRD SEC-009).
 *
 * The lint rule says the same thing; this test reads the source itself, so
 * the rule holds even if the lint configuration is changed.
 */
const SOURCES = import.meta.glob<string>("../../../src/**/*.{ts,tsx}", {
  eager: true,
  query: "?raw",
  import: "default",
});

/** The modules each source file imports, as written. */
function importsOf(source: string): string[] {
  return [
    ...source.matchAll(/\bfrom\s+"([^"]+)"|\bimport\(\s*"([^"]+)"\s*\)/g),
  ].map((match) => match[1] ?? match[2] ?? "");
}

function importers(pattern: RegExp): string[] {
  return Object.entries(SOURCES)
    .filter(([, source]) =>
      importsOf(source).some((name) => pattern.test(name)),
    )
    .map(([path]) => path.replace("../../../", ""))
    .sort();
}

describe("the AI layer's boundaries (D-17, SEC-009)", () => {
  it("reads the app's source", () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
    expect(SOURCES["../../../src/ai/gateway.ts"]).toContain("class AiGateway");
  });

  it("only the gateway imports a provider", () => {
    expect(importers(/(^|\/)fake-provider$|\/ai\/providers\//)).toEqual([
      "src/ai/gateway.ts",
    ]);
  });

  it("only the gateway and the disclosure dialog import the consent module", () => {
    expect(importers(/(^|\/)consent$/)).toEqual([
      "src/ai/gateway.ts",
      "src/ui/components/AiDisclosureDialog.tsx",
    ]);
  });

  it("only the dialog makes a consent token, and only the gateway uses one up", () => {
    const using = (name: string): string[] =>
      Object.entries(SOURCES)
        .filter(
          ([path, source]) =>
            !path.endsWith("/ai/consent.ts") && source.includes(name),
        )
        .map(([path]) => path.replace("../../../", ""))
        .sort();

    expect(using("grantConsent")).toEqual([
      "src/ui/components/AiDisclosureDialog.tsx",
    ]);
    expect(using("consumeConsent")).toEqual(["src/ai/gateway.ts"]);
  });

  // Invariant 6: a reflection is deleted when an entry it was built from
  // changes. A real provider must never be connectable in a build that
  // lacks the engine that does it, or that does not run it.
  it("the dependency engine exists and is run by the app shell (invariant 6)", () => {
    const paths = Object.keys(SOURCES);
    const shell = SOURCES["../../../src/app/App.tsx"] ?? "";
    const lock = SOURCES["../../../src/app/SessionControls.tsx"] ?? "";
    const rules = SOURCES["../../../src/domain/dependency-rules.ts"] ?? "";

    expect(paths).toContain("../../../src/domain/deps/invalidate.ts");
    expect(shell).toContain("invalidation.start()");
    expect(lock).toContain("services.invalidation.stop()");
    // Every kind of record built by AI has a rule.
    expect(rules).toContain("REFLECT_SESSION_RULE");
  });

  // ADR-0023: a saved provider key is read in one module. The stores hold
  // every kind, and the conflict code shows a key by its label only.
  it("only the credentials module and the stores name the provider key's kind", () => {
    const naming = Object.entries(SOURCES)
      .filter(([, source]) => source.includes('"provider-credential"'))
      .map(([path]) => path.replace("../../../", ""))
      .sort();

    expect(naming).toEqual([
      "src/ai/credentials.ts",
      "src/storage/encrypted-record-store.ts",
      "src/storage/record-store.ts",
      "src/sync/card-conflicts.ts",
      "src/ui/screens/sync/CardConflicts.tsx",
    ]);
    // The screen that shows a key changed in two places shows its label.
    expect(SOURCES["../../../src/ui/screens/sync/CardConflicts.tsx"]).toContain(
      "credentialWords(describeCredential(",
    );
  });

  it("only a provider adapter reaches the network, and nothing reaches the Warmly API", () => {
    const ai = Object.entries(SOURCES).filter(([path]) =>
      path.includes("/src/ai/"),
    );

    expect(ai.length).toBeGreaterThanOrEqual(4);
    for (const [path, source] of ai) {
      // Invariant 1: there is never a Warmly server between the person
      // and their provider.
      expect(source, path).not.toMatch(/XMLHttpRequest|WebSocket|api\/client/);
      if (!path.includes("/src/ai/providers/")) {
        expect(source, path).not.toMatch(/\bfetch\(/);
      }
    }
  });

  it("an adapter sends to its provider's one endpoint, through one function", () => {
    const adapters = Object.entries(SOURCES).filter(([path]) =>
      path.includes("/src/ai/providers/"),
    );
    const fetching = adapters
      .filter(([, source]) => /\bfetch\(/.test(source))
      .map(([path]) => path.replace("../../../", ""));

    // One place calls `fetch`, with the endpoint it is handed.
    expect(fetching).toEqual(["src/ai/providers/request.ts"]);
    expect(SOURCES["../../../src/ai/providers/request.ts"]).toContain(
      "fetch(outgoing.endpoint, {",
    );
    for (const [path, source] of adapters) {
      // No address is written in an adapter: each comes from `PROVIDERS`.
      expect(source, path).not.toMatch(/https?:\/\//);
      expect(source, path).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    }
  });

  // ADR-0007 is accepted: the gateway connects the adapters, and nothing
  // else may hold one or be handed a key.
  it("only the gateway connects an adapter, and only there is a key asked for", () => {
    expect(importers(/\/ai\/providers\/|^\.\/providers\//)).toEqual([
      "src/ai/gateway.ts",
    ]);

    const asking = Object.entries(SOURCES)
      .filter(([, source]) => /\.keyFor\(/.test(source))
      .map(([path]) => path.replace("../../../", ""));
    expect(asking).toEqual(["src/ai/gateway.ts"]);
  });

  it("nothing calls the gateway on a timer or from storage or sync code", () => {
    const callers = importers(/\/ai\/gateway$/);

    for (const path of callers) {
      expect(path).not.toMatch(/^src\/(sync|storage|domain)\//);
    }
    for (const [path, source] of Object.entries(SOURCES)) {
      if (
        path.includes("/src/ai/") &&
        !path.endsWith("/ai/request-controller.ts")
      ) {
        expect(source, path).not.toMatch(/setTimeout|setInterval/);
      }
    }
  });

  it("the one timer in the AI code stops a request and can never send one", () => {
    const source = SOURCES["../../../src/ai/request-controller.ts"] ?? "";
    // Comments describe timers in words; only code is looked at.
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");

    expect(code).not.toMatch(
      /setInterval|requestAnimationFrame|requestIdleCallback/,
    );
    expect(code.match(/setTimeout\(/g)).toHaveLength(1);
    // What the timer runs: stop the request that is waiting. Nothing else.
    expect(code).toMatch(
      /setTimeout\(\(\) => \{\s*this\.#stop\("timeout"\);\s*\}, this\.#timeoutMs\)/,
    );
    // The only place a request is sent is `confirm`, which needs consent.
    expect(code.match(/this\.#send\(/g)).toHaveLength(1);
    expect(code).toMatch(
      /async confirm\(consent: ConsentToken\)[\s\S]*this\.#send\(request, consent, abort\.signal\)/,
    );
    // `retry` only reopens the dialog.
    const retry = code.slice(
      code.indexOf("  retry(): void {"),
      code.indexOf("  reset(): void {"),
    );
    expect(retry).toContain('phase: "awaiting-consent"');
    expect(retry).not.toMatch(/#send|confirm\(/);
  });
});
