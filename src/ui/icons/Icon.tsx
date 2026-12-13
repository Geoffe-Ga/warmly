/**
 * The hand-drawn icon set (issue #156, pick 3 of the look in #154).
 *
 * Line icons on a 24 unit grid, roughened by one fixed SVG filter so they
 * look drawn by hand. An icon is decoration beside words that already say
 * what a link or button is: it is hidden from assistive technology, is
 * never the only way to tell a state or an action. A drawing never changes;
 * the one icon that moves at all is the heart beside the app's name, which
 * its wrapper scales after a save (`AppHeart`, `src/app/App.tsx`).
 *
 * Colour comes from the stylesheet (`.icon` in `src/styles.css`), never
 * from an attribute here.
 */
import type { JSX } from "preact";

import type { IconName } from "./names";

/** The id of the roughening filter that {@link IconFilter} defines. */
export const ROUGHEN_FILTER_ID = "icon-roughen";

/** What one icon is made of. */
interface Drawing {
  /** Every stroke of the icon, as one path. */
  readonly line: string;
  /** The closed shapes that carry the pale wash, if the icon has any. */
  readonly wash?: string;
}

const BOOK = "M6 4.5h11.5v15H6z";
const BUBBLE = "M4.5 5.5h15v10.5h-8l-4 3.5V16h-3z";
const FRONT_CARD = "M4 8.5h13V19H4z";
const FOLDER = "M3.5 6.5h6l2 2.5h9v10h-17z";
const LOCK_BODY = "M6 11h12v9H6z";
const SCREEN = "M3.5 5.5h11v8h-11z";
const PHONE = "M15.5 9.5h5v10.5h-5z";
const KNOBS =
  "M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0";
const HEART =
  "M12 19.5c-4.5-2.8-7.5-5.9-7.5-9.4a3.9 3.9 0 0 1 7.5-1.6a3.9 3.9 0 0 1 7.5 1.6c0 3.5-3 6.6-7.5 9.4z";

const DRAWINGS: Readonly<Record<IconName, Drawing>> = {
  journal: { wash: BOOK, line: `${BOOK}M9 4.5v15M12 9h3M12 12.5h3` },
  reflect: { wash: BUBBLE, line: `${BUBBLE}M8.5 9.5h7M8.5 12.5h4.5` },
  cards: {
    wash: FRONT_CARD,
    line: `${FRONT_CARD}M7 5.5h13V16M7.5 12.5h6M7.5 15.5h3.5`,
  },
  collections: { wash: FOLDER, line: `${FOLDER}M7.5 13.5h9` },
  lock: {
    wash: LOCK_BODY,
    line: `${LOCK_BODY}M8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 14.5v2`,
  },
  sync: {
    line: "M19 12a7 7 0 0 1-12.6 4.2M5 12a7 7 0 0 1 12.6-4.2M17.8 4v3.9h-3.9M6.2 20v-3.9h3.9",
  },
  devices: {
    wash: `${SCREEN}${PHONE}`,
    line: `${SCREEN}M2.5 16.5h10${PHONE}M17.5 17.5h1`,
  },
  settings: {
    wash: KNOBS,
    line: `M4 7h9M17 7h3M4 17h3M11 17h9${KNOBS}`,
  },
  heart: { wash: HEART, line: HEART },
  check: { line: "M5 12.5l4.5 4.5L19 7.5" },
};

/**
 * One icon, shown beside the words that name its link or button.
 *
 * @param props - Which icon to draw.
 * @returns A decorative `<svg>`, hidden from assistive technology.
 */
export function Icon(props: { readonly name: IconName }): JSX.Element {
  const drawing = DRAWINGS[props.name];
  return (
    <svg
      class="icon"
      data-icon={props.name}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <g filter={`url(#${ROUGHEN_FILTER_ID})`}>
        {drawing.wash !== undefined && (
          <path class="icon__wash" d={drawing.wash} />
        )}
        <path class="icon__line" d={drawing.line} />
      </g>
    </svg>
  );
}

/**
 * The filter that roughens every icon. The app shell renders it once; each
 * {@link Icon} refers to it by id. Its noise has a fixed seed, so an icon
 * looks the same every time and nothing moves.
 *
 * @returns An `<svg>` that takes no room and holds only the filter.
 */
export function IconFilter(): JSX.Element {
  return (
    <svg
      class="icon-filter"
      width="0"
      height="0"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        {/* A region with room on every side, so a thin drawing (a single
            line) is not clipped when the noise moves it. */}
        <filter
          id={ROUGHEN_FILTER_ID}
          filterUnits="userSpaceOnUse"
          x="-2"
          y="-2"
          width="28"
          height="28"
        >
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.9"
            numOctaves="1"
            seed="4"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="1.8"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
