import type { JSX } from "preact";

import { Link } from "../../../app/navigation";
import { pathFor } from "../../../app/routes";
import { useServices } from "../../../app/services";
import { Card } from "../../components/Card";
import { PageLayout } from "../../components/PageLayout";

/**
 * What it means when a Creekmasons account's plan does not include Warmly
 * (ADR-0018). Fixed words only: no plan name and no price, which live on
 * the account app's pricing page. Nothing private is shown, so anyone may
 * see it in any state.
 *
 * @returns The screen.
 */
export function WorkshopPlan(): JSX.Element {
  const { creekmasons } = useServices();
  return (
    <PageLayout
      title="Your plan doesn't include Warmly"
      lead="Your Creekmasons account can sign in, but its plan doesn't include Warmly, so your journal isn't syncing."
    >
      <Card heading="Nothing is lost">
        <p>
          Everything you've written is still saved on this device, encrypted,
          and you can keep writing. It will sync once your plan includes Warmly.
        </p>
        <p>
          You can still see and remove the devices on your account in{" "}
          <Link href={pathFor("devices")}>Manage Devices</Link>.
        </p>
      </Card>
      {creekmasons !== undefined && (
        <Card heading="Change your plan">
          <p>Plans are chosen on your Creekmasons account, not in Warmly.</p>
          <p>
            <a href={creekmasons.pricingUrl} rel="noopener noreferrer">
              See the Workshop plans
            </a>
          </p>
        </Card>
      )}
    </PageLayout>
  );
}
