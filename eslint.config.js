// @ts-check
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Modules that are an AI provider: the stand-in now, the adapters later. */
const AI_PROVIDER_MODULES = {
  group: ["**/fake-provider", "**/ai/providers/*"],
  message:
    "Only src/ai/gateway.ts may import an AI provider (D-17). Call services.ai.",
};

/** The module that makes consent tokens. */
const AI_CONSENT_MODULE = {
  group: ["**/ai/consent", "./consent"],
  message:
    "Only the disclosure dialog may make a consent token (SEC-009). Show AiDisclosureDialog.",
};

export default tseslint.config(
  {
    ignores: [
      "dist/",
      "dev-dist/",
      "dist-e2e/",
      "coverage/",
      "node_modules/",
      "playwright-report/",
      "test-results/",
      "reports/",
      ".stryker-tmp/",
      ".venv/",
      "htmlcov/",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "tests/frontend/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["*.config.{js,ts}", "e2e/**/*.ts", "config/**/*.ts"],
    languageOptions: { globals: globals.node },
  },
  {
    // Cloudflare Pages: the build plugin runs in Node, the API proxy runs
    // in a Worker, which has the browser's fetch, Request and Response.
    files: ["deploy/**/*.ts"],
    languageOptions: { globals: globals.serviceworker },
  },
  {
    // The sign-in smoke test runs the app's browser code under Node, and
    // reads files and the environment to find the server it talks to.
    files: ["tests/live/**/*.ts"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    // Throwaway spikes: pages that run in a browser, and the Node scripts
    // that drive them (whose `page.evaluate` callbacks run in the page).
    files: ["spikes/**/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ["spikes/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    rules: {
      // Logging is a privacy risk (PRD §8): no stray console output of content.
      "no-console": "error",
    },
  },
  {
    // Only the gateway may hold or call an AI provider (decision D-17), so
    // that "no consent, no call" cannot be walked around.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/ai/gateway.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [AI_PROVIDER_MODULES] }],
    },
  },
  {
    // For the files it matches, this block's `no-restricted-imports`
    // replaces the block above (later config wins), which is why it lists
    // the provider modules again.
    // A consent token is made in one place: the confirm button of the
    // disclosure dialog (PRD SEC-009). Nothing else may import the module
    // that makes them.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/ai/gateway.ts", "src/ui/components/AiDisclosureDialog.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [AI_PROVIDER_MODULES, AI_CONSENT_MODULE] },
      ],
    },
  },
  {
    // Every E2E spec must use the project's `test`, which fails any test that
    // contacts a host outside the allowlist or triggers a CSP violation.
    files: ["e2e/**/*.spec.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              message:
                "Import { test, expect } from '../fixtures/test' so the egress guard applies.",
            },
          ],
        },
      ],
    },
  },
  prettier,
);
