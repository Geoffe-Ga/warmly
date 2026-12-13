import type { JSX } from "preact";

import { Link } from "../../app/navigation";
import { PRIMARY_ACTIONS } from "../../app/routes";
import { Icon } from "../icons/Icon";
import { Illustration } from "../illustrations/Illustration";
import { PageHeading } from "../components/PageHeading";

/** A soft hyphen: shown, as a hyphen, only where a line breaks. */
const SOFT_HYPHEN = "\u00AD";

/**
 * A label that may break inside its longest word. A browser does not
 * hyphenate a capitalised word by itself, and a narrow square cannot hold
 * "Conversation" on one line. The link's name stays the plain label.
 *
 * @param label - The label as it is named.
 * @returns The label to show, with the place it may break.
 */
export function breakable(label: string): string {
  return label.replace("Conversation", `Conver${SOFT_HYPHEN}sation`);
}

/**
 * Home (PRD UX-001): exactly three primary actions and nothing unsolicited.
 * The picture above the heading is decoration and says nothing. The three
 * actions are three equal squares in one row, an icon above each label.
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
        <ul class="action-list action-list--squares">
          {PRIMARY_ACTIONS.map((action) => (
            <li key={action.path}>
              <Link
                href={action.path}
                label={action.label}
                class="action action--square"
              >
                {action.icon !== undefined && <Icon name={action.icon} />}
                <span class="action__label">{breakable(action.label)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
