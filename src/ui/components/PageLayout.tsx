import type { ComponentChildren, JSX } from "preact";

import { Link } from "../../app/navigation";
import {
  Illustration,
  type IllustrationName,
} from "../illustrations/Illustration";
import { PageHeading } from "./PageHeading";

/** The way back from a screen to the one it belongs under. */
export interface BackLink {
  /** The in-app path to go back to. */
  readonly href: string;
  /** The link's words, for example "Back to your journal". */
  readonly label: string;
}

/** Props for {@link PageLayout}. */
export interface PageLayoutProps {
  /** Text of the screen's single `<h1>`. */
  readonly title: string;
  /**
   * The way back, shown above the heading so it is on screen however long
   * the page is.
   */
  readonly back?: BackLink | undefined;
  /**
   * A picture that opens the screen, above the heading. Decoration only:
   * the screen must say everything without it.
   */
  readonly picture?: IllustrationName;
  /** One sentence under the heading saying what the screen is for. */
  readonly lead?: string;
  readonly children?: ComponentChildren;
}

/**
 * Standard screen body: the way back if there is one, a picture if the
 * screen opens with one, the page heading, an optional lead sentence, and
 * the content stacked with consistent spacing.
 *
 * @param props - See {@link PageLayoutProps}.
 * @returns The screen body.
 */
export function PageLayout(props: PageLayoutProps): JSX.Element {
  return (
    <>
      {props.back !== undefined && (
        <p class="back-link">
          <Link href={props.back.href}>{props.back.label}</Link>
        </p>
      )}
      {props.picture !== undefined && (
        <Illustration name={props.picture} size="lead" />
      )}
      <PageHeading>{props.title}</PageHeading>
      {props.lead !== undefined && <p class="page-lead">{props.lead}</p>}
      <div class="stack">{props.children}</div>
    </>
  );
}
