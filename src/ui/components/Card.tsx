import type { ComponentChildren, JSX } from "preact";

/** Props for {@link Card}. */
export interface CardProps {
  readonly children: ComponentChildren;
  /** Optional heading; when present the card is a labelled region. */
  readonly heading?: string;
  /**
   * An `id` for the heading, when a link on the same page goes to it
   * (see `SectionLinks`). The heading can then take focus.
   */
  readonly headingId?: string;
}

/**
 * A bordered surface that groups related content.
 *
 * @param props - See {@link CardProps}.
 * @returns A `<section>` with an optional `<h2>`.
 */
export function Card(props: CardProps): JSX.Element {
  return (
    <section class="card">
      {props.heading !== undefined &&
        (props.headingId === undefined ? (
          <h2>{props.heading}</h2>
        ) : (
          <h2 id={props.headingId} tabIndex={-1}>
            {props.heading}
          </h2>
        ))}
      {props.children}
    </section>
  );
}
