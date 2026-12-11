/**
 * Clerk's browser SDK, behind the little Warmly uses (ADR-0018).
 *
 * This module is only ever imported dynamically, so the SDK is a separate
 * file that the first visit never downloads and the service worker never
 * caches. The `no-rhc` build is used: it never loads code from another
 * origin, which the Content Security Policy would refuse anyway.
 */
import { Clerk, isClerkAPIResponseError } from "@clerk/clerk-js/no-rhc";

import { AuthError } from "./auth-client";
import type { ClerkBrowser } from "./creekmasons-account";

const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;

function authError(error: unknown): AuthError {
  if (error instanceof AuthError) {
    return error;
  }
  if (!isClerkAPIResponseError(error) || error.status >= FIRST_SERVER_ERROR) {
    // Clerk could not be reached or could not answer: the password was
    // never judged, so it must not be reported as wrong.
    return new AuthError("offline");
  }
  return new AuthError(
    error.status === TOO_MANY_REQUESTS ? "rate_limited" : "invalid_credentials",
  );
}

/**
 * Load the Clerk instance and its session, if there is one.
 *
 * @param publishableKey - The instance's publishable key.
 * @returns The SDK, narrowed to what Warmly uses.
 * @throws AuthError `offline` if Clerk cannot be loaded.
 */
export async function loadClerkBrowser(
  publishableKey: string,
): Promise<ClerkBrowser> {
  const clerk = new Clerk(publishableKey);
  try {
    await clerk.load({ telemetry: false });
  } catch {
    throw new AuthError("offline");
  }
  return {
    token: async (fresh) =>
      (await clerk.session?.getToken({ skipCache: fresh })) ?? undefined,
    reverify: async (password) => {
      const session = clerk.session;
      if (session === undefined || session === null) {
        throw new AuthError("invalid_credentials");
      }
      try {
        await session.startVerification({ level: "first_factor" });
        const result = await session.attemptFirstFactorVerification({
          strategy: "password",
          password,
        });
        if (result.status !== "complete") {
          throw new AuthError("invalid_credentials");
        }
      } catch (error) {
        throw authError(error);
      }
    },
    signOut: () => clerk.signOut(),
  };
}
