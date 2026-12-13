/**
 * The app's pictures (issue #157, pick 4 of the look in #154).
 *
 * There is one: "Letters", an envelope sealed with a heart, a ruled note
 * tucked behind it and a dotted path a letter might fly along. A picture
 * is decoration: it is hidden from assistive technology, holds no words,
 * and never stands for anything the page does not also say.
 *
 * Colour comes from the stylesheet (`.illustration` in `src/styles.css`),
 * never from an attribute here. Each line that draws in when the picture
 * appears is a `path` of its own with the class `illustration__draws` and
 * a `pathLength` of one, so a single dash covers it.
 */
import type { JSX } from "preact";

/** The name of a picture. */
export type IllustrationName = "letters";

/**
 * How tall a picture is: `lead` where it opens a screen, `column` where
 * it sits among other content.
 */
export type IllustrationSize = "lead" | "column";

const SMALL_HEART =
  "c-2.8-1.8-4.6-3.5-4.6-5.6a2.4 2.4 0 0 1 4.6-1a2.4 2.4 0 0 1 4.6 1c0 2.1-1.8 3.8-4.6 5.6z";

/** The note, the envelope over it, its seal, and the dotted path. */
function Letters(): JSX.Element {
  return (
    <>
      <g transform="rotate(-8 225 40)">
        <path
          class="illustration__note"
          d="M199 16h52a3 3 0 0 1 3 3v45h-58V19a3 3 0 0 1 3-3z"
        />
        <path
          class="illustration__rule illustration__draws"
          pathLength="1"
          d="M204 28h42"
        />
        <path
          class="illustration__rule illustration__draws"
          pathLength="1"
          d="M204 37h42"
        />
        <path
          class="illustration__rule illustration__draws"
          pathLength="1"
          d="M204 46h26"
        />
      </g>
      <path
        class="illustration__envelope illustration__draws"
        pathLength="1"
        d="M162 40h76a4 4 0 0 1 4 4v48a4 4 0 0 1-4 4h-76a4 4 0 0 1-4-4V44a4 4 0 0 1 4-4z"
      />
      <path
        class="illustration__flap illustration__draws"
        pathLength="1"
        d="M159 43l41 29l41-29"
      />
      <path
        class="illustration__seal"
        d="M191 72a9 9 0 1 0 18 0a9 9 0 1 0-18 0z"
      />
      <path class="illustration__seal-heart" d={`M200 76.5${SMALL_HEART}`} />
      <path class="illustration__flight" d="M152 56c-16-4-14-24-32-28" />
      <path class="illustration__flight-heart" d={`M113 28.5${SMALL_HEART}`} />
    </>
  );
}

const PICTURES: Readonly<Record<IllustrationName, () => JSX.Element>> = {
  letters: Letters,
};

/**
 * A decorative picture. The drawing is scaled to fit the band it sits in,
 * whole and centred, whatever the band's shape: it is never cropped and
 * cannot make a page scroll sideways.
 *
 * @param props - Which picture, and how tall (`column` when omitted).
 * @returns An `<svg>` hidden from assistive technology.
 */
export function Illustration(props: {
  readonly name: IllustrationName;
  readonly size?: IllustrationSize;
}): JSX.Element {
  const Picture = PICTURES[props.name];
  return (
    <svg
      class={`illustration illustration--${props.size ?? "column"}`}
      data-illustration={props.name}
      viewBox="100 8 164 96"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
    >
      <Picture />
    </svg>
  );
}
