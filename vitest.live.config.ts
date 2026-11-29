import { defineConfig } from "vitest/config";

/**
 * The sign-in smoke test (issue 78), which talks to a real auth server.
 *
 * It is not part of `npm test`: unit tests may not use the network, and
 * this needs a server to be running. `scripts/smoke-auth.sh` runs it.
 */
export default defineConfig({
  test: {
    environment: "jsdom",
    environmentOptions: {
      // The app's origin, which the emailed links return to.
      jsdom: {
        url: process.env["WARMLY_SMOKE_APP_ORIGIN"] ?? "http://localhost:4175",
      },
    },
    include: ["tests/live/**/*.live.test.ts"],
    // One file, in order: each step uses the account the earlier ones made.
    fileParallelism: false,
    bail: 1,
    testTimeout: 660_000,
    hookTimeout: 60_000,
  },
});
