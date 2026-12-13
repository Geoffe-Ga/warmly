import type { JSX } from "preact";

import { LOCKED_PATH } from "../../../app/access";
import type { Onboarding } from "../../../app/onboarding";
import { pathFor } from "../../../app/routes";
import { useServices } from "../../../app/services";
import type { KeyVault } from "../../../crypto/key-vault";
import { Button } from "../../components/Button";
import { PageLayout } from "../../components/PageLayout";
import { BoundaryNotice } from "../help/boundaries";

/**
 * Decide where a newly signed-in user goes, which depends on their keys:
 * a trusted device unlocks locally; an account with keys needs its recovery
 * key on a new device; and an account that never finished setting up (for
 * example, the tab was closed before the recovery key was confirmed) creates
 * its keys now.
 *
 * @param vault - The key vault.
 * @param onboarding - Where a new recovery key is held until confirmed.
 * @returns The path to go to.
 */
export async function afterSignIn(
  vault: KeyVault,
  onboarding: Onboarding,
): Promise<string> {
  if (await vault.hasKeysOnThisDevice()) {
    return LOCKED_PATH;
  }
  if (await vault.accountHasKeys()) {
    return pathFor("recover");
  }
  onboarding.holdRecoveryKey(await vault.createAccountKeys());
  return pathFor("recovery-key");
}

/**
 * Sign in with a Creekmasons account, the only way in (ADR-0019). Signing in
 * happens on the Creekmasons account page, which sends the person back to
 * {@link CreekmasonsReturn}. Signing in proves who the user is; their journal
 * stays locked until this device unlocks it or they use the recovery key.
 * Being where a new account starts, it also says what Warmly is not (RF-012).
 *
 * @returns The sign-in screen.
 */
export function SignIn(): JSX.Element {
  const { creekmasons } = useServices();

  if (creekmasons === undefined) {
    return (
      <PageLayout
        title="Sign in"
        picture="letters"
        lead="Signing in isn't available in this version of Warmly."
      >
        <p>
          Nothing has been sent anywhere. Anything already on this device stays
          here, encrypted.
        </p>
        <BoundaryNotice />
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title="Sign in"
      picture="letters"
      lead="Sign in with your Creekmasons account."
    >
      <p>
        Warmly uses your Creekmasons account: you sign in on the Creekmasons
        account page, then come back here. Your journal stays encrypted on this
        device. Signing in proves who you are; only this device or your recovery
        key can open your journal.
      </p>
      <div class="button-row">
        <Button
          variant="primary"
          onClick={() => {
            creekmasons.begin();
          }}
        >
          Continue with your Creekmasons account
        </Button>
      </div>
      <BoundaryNotice />
    </PageLayout>
  );
}
