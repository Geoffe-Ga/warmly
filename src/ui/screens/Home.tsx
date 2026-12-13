import type { JSX } from "preact";

import { Link } from "../../app/navigation";
import { PRIMARY_ACTIONS } from "../../app/routes";
import { Icon } from "../icons/Icon";
import { Illustration } from "../illustrations/Illustration";
import { PageHeading } from "../components/PageHeading";

/**
 * Home (PRD UX-001): exactly three primary actions and nothing unsolicited.
 * The picture above the heading is decoration and says nothing.
 * No summaries, scores, judgments or AI calls belong on this screen.
 *
 * @returns The Home screen.
 */
export function Home(): JSX.Element {
  return (
    <>
      <Illustration name="letters" size="lead" />
      <PageHeading>Warmly</PageHeading>
      <nav aria-label="Primary">
        <ul class="action-list">
          {PRIMARY_ACTIONS.map((action) => (
            <li key={action.path}>
              <Link href={action.path} class="action">
                {action.icon !== undefined && <Icon name={action.icon} />}
                {action.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
