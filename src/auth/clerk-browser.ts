/**
 * Clerk's browser SDK, behind the little Warmly uses (ADR-0018).
 *
 * This module is only ever imported dynamically, so the SDK is a separate
 * file that the first visit never downloads and the service worker never
 * caches. The `no-rhc` build is used: it never loads code from another
 * origin, which the Content Security Policy would refuse anyway.
 */
import {
  Clerk,
  type ClerkAPIResponseError,
  isClerkAPIResponseError,
} from "@clerk/clerk-js/no-rhc";

import { AuthError } from "./auth-client";
import type { ClerkBrowser } from "./creekmasons-account";

const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;
// The code Clerk gives when an account is locked after too many wrong
// passwords (named in the SDK's own types, `ClerkAPIError`).
const USER_LOCKED = "user_locked";

/**
 * Whether this is Clerk's own answer to the request.
 *
 * Anything else (the network failing, a server error) means Clerk was
 * not reached or could not answer, so it judged nothing.
 */
function answered(error: unknown): error is ClerkAPIResponseError {
  return isClerkAPIResponseError(error) && error.status < FIRST_SERVER_ERROR;
}

/** Why the password could not be confirmed. */
function authError(error: unknown): AuthError {
  if (error instanceof AuthError) {
    return error;
  }
  if (!answered(error)) {
    // Clerk could not be reached or could not answer: the password was
    // never judged, so it must not be reported as wrong.
    return new AuthError("offline");
  }
  const locked = error.errors.some((entry) => entry.code === USER_LOCKED);
  return new AuthError(
    locked || error.status === TOO_MANY_REQUESTS
      ? "rate_limited"
      : "invalid_credentials",
  );
}

/**
 * Why Clerk could not be loaded or gave no token.
 *
 * Not reached, a server error and "slow down" all pass with time, so they
 * are `offline`. Any other answer is Clerk refusing, which waiting does
 * not fix: `refused`.
 */
function reachError(error: unknown): AuthError {
  if (error instanceof AuthError) {
    return error;
  }
  const passing = !answered(error) || error.status === TOO_MANY_REQUESTS;
  return new AuthError(passing ? "offline" : "refused");
}

/**
 * Load the Clerk instance and its session, if there is one.
 *
 * @param publishableKey - The instance's publishable key.
 * @returns The SDK, narrowed to what Warmly uses.
 * @throws AuthError `offline` if Clerk cannot be reached, `refused` if it
 *   answered and would not load (a key it does not accept, say).
 */
export async function loadClerkBrowser(
  publishableKey: string,
): Promise<ClerkBrowser> {
  const clerk = new Clerk(publishableKey);
  try {
    await clerk.load({ telemetry: false });
  } catch (error) {
    throw reachError(error);
  }
  return {
    // `load()` has finished, so `clerk.session` is Clerk's answer and not a
    // session still on its way: no session here means signed out. Offline,
    // this version of the SDK throws (`ClerkOfflineError`) and never gives
    // `null`, so a lost connection cannot pass for "no session".
    token: async (fresh) => {
      try {
        return (
          (await clerk.session?.getToken({ skipCache: fresh })) ?? undefined
        );
      } catch (error) {
        throw reachError(error);
      }
    },
    reverify: async (password) => {
      const session = clerk.session;
      if (session === undefined || session === null) {
        throw new AuthError("invalid_credentials");
      }
      try {
        const started = await session.startVerification({
          level: "first_factor",
        });
        const factors = started.supportedFirstFactors;
        if (
          Array.isArray(factors) &&
          !factors.some((factor) => factor.strategy === "password")
        ) {
          // An account that signs in another way has no password to check.
          throw new AuthError("password_not_set");
        }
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
