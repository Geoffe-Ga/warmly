import type { JSX } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";

import { Link, NavigationContext } from "../../../app/navigation";
import { pathFor } from "../../../app/routes";
import { useServices } from "../../../app/services";
import { ApiError } from "../../../api/client";
import { Button } from "../../components/Button";
import { PageLayout } from "../../components/PageLayout";
import { StatusBanner } from "../../components/StatusBanner";
import { describeError } from "../../error-messages";
import { afterSignIn } from "./SignIn";

type Progress =
  | { readonly kind: "working" }
  | { readonly kind: "nothing" }
  | { readonly kind: "refused" }
  | { readonly kind: "plan" }
  | { readonly kind: "error"; readonly message: string };

/**
 * Said here when the account's plan leaves Warmly out. The shell's own line
 * about it is for a signed-in device, so this is the one place it is said.
 */
export const PLAN_LEAVES_WARMLY_OUT =
  "Your Creekmasons plan doesn't include Warmly.";

/** Whether the server refused because of the account's plan (ADR-0018). */
function isPlanRefusal(error: unknown): boolean {
  return error instanceof ApiError && error.code === "plan_required";
}

/**
 * Where the Creekmasons account app sends the person back to (ADR-0018,
 * ADR-0019).
 * It finishes signing in, then goes where any sign-in goes: unlock, the
 * recovery key, or making the account's keys. Signing in proves who the
 * person is; the journal stays locked until this device unlocks it.
 *
 * @returns The screen.
 */
export function CreekmasonsReturn(): JSX.Element {
  const { creekmasons, vault, session, onboarding } = useServices();
  const { navigate } = useContext(NavigationContext);
  const [progress, setProgress] = useState<Progress>(() =>
    creekmasons?.pending() === true ? { kind: "working" } : { kind: "nothing" },
  );

  useEffect(() => {
    if (creekmasons === undefined || !creekmasons.pending()) {
      return;
    }
    let current = true;
    void (async () => {
      try {
        if (!(await creekmasons.finish())) {
          if (current) {
            setProgress({ kind: "refused" });
          }
          return;
        }
        const destination = await afterSignIn(vault, onboarding);
        // As on the sign-in screen: the session and the destination change
        // together, so the access rules never see one without the other.
        if (session.state === "signed_out") {
          session.signIn();
        }
        navigate(destination);
      } catch (error) {
        if (current) {
          setProgress(
            isPlanRefusal(error)
              ? { kind: "plan" }
              : { kind: "error", message: describeError(error) },
          );
        }
      }
    })();
    return () => {
      current = false;
    };
  }, [creekmasons, vault, session, onboarding, navigate]);

  if (creekmasons === undefined) {
    return (
      <PageLayout
        title="Sign in with Creekmasons"
        lead="Signing in isn't available in this version of Warmly."
      >
        <p>
          <Link href={pathFor("sign-in")}>Sign in</Link>
        </p>
      </PageLayout>
    );
  }

  return (
    <PageLayout title="Sign in with Creekmasons">
      {progress.kind === "working" && <p role="status">Signing you in…</p>}
      {progress.kind === "nothing" && (
        <p>
          There's no sign-in to finish here.{" "}
          <Link href={pathFor("sign-in")}>Sign in</Link>
        </p>
      )}
      {progress.kind === "plan" && (
        <>
          <StatusBanner tone="error" label="Not signed in">
            {PLAN_LEAVES_WARMLY_OUT}{" "}
            <Link href={pathFor("workshop-plan")}>What this means</Link>
          </StatusBanner>
          <p>
            <Link href={pathFor("sign-in")}>Back to sign in</Link>
          </p>
        </>
      )}
      {(progress.kind === "refused" || progress.kind === "error") && (
        <>
          <StatusBanner tone="error" label="Not signed in">
            {progress.kind === "error"
              ? progress.message
              : "Your Creekmasons account didn't sign you in. Nothing was changed."}
          </StatusBanner>
          <div class="button-row">
            <Button
              variant="primary"
              onClick={() => {
                creekmasons.begin();
              }}
            >
              Try again
            </Button>
          </div>
          <p>
            <Link href={pathFor("sign-in")}>Back to sign in</Link>
          </p>
        </>
      )}
    </PageLayout>
  );
}
