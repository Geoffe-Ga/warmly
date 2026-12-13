/**
 * Links to the sections of the page they are on.
 *
 * A section link is a real `<a href="#id">`, so it can be copied, opened
 * in a new tab and read by a screen reader as a link. The router never
 * sees it: routes are matched on the path alone, and a fragment is not
 * part of the path. A plain click is handled here instead of being left
 * to the browser, because browsers differ in what they do with keyboard
 * focus after a fragment link: this moves focus to the section's heading
 * every time.
 *
 * A fragment goes in the address, so it is only ever a fixed name written
 * in the source ({@link sectionHref} refuses anything else). Never build
 * one from something the person wrote.
 */
import type { JSX } from "preact";
import { useEffect } from "preact/hooks";

/** One section of a page: the `id` of its heading and the words for its link. */
export interface Section {
  /** Lower-case words joined by hyphens, such as `recovery-key`. */
  readonly id: string;
  readonly label: string;
}

/** What a section's `id` may be: fixed lower-case words, nothing else. */
const SECTION_ID = /^[a-z]+(?:-[a-z]+)*$/;

/**
 * The link target for a section of this page.
 *
 * @param id - The section's `id`.
 * @returns `#` and the id.
 * @throws Error if the id is not lower-case words joined by hyphens, which
 *   keeps record IDs, digits and anything typed out of the address.
 */
export function sectionHref(id: string): string {
  if (!SECTION_ID.test(id)) {
    throw new Error(
      "A section id is lower-case words joined by hyphens, fixed in the source",
    );
  }
  return `#${id}`;
}

/**
 * Move keyboard focus and the viewport to a section's heading.
 *
 * @param id - The section's `id`.
 * @returns Whether the section is on the page.
 */
export function goToSection(id: string): boolean {
  const heading = document.getElementById(id);
  if (heading === null) {
    return false;
  }
  heading.focus();
  // Focus alone brings the heading into view somewhere; this puts it at
  // the top. (The test DOM has no scrolling, hence the check.)
  if (typeof heading.scrollIntoView === "function") {
    heading.scrollIntoView();
  }
  return true;
}

function isPlainLeftClick(event: MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/**
 * Follow a section link: one history entry for a section the address does
 * not already name, none for pressing the same link again.
 */
function follow(event: MouseEvent, id: string): void {
  if (!isPlainLeftClick(event)) {
    return;
  }
  event.preventDefault();
  const href = sectionHref(id);
  if (window.location.hash !== href) {
    window.history.pushState(null, "", href);
  }
  goToSection(id);
}

/** Props for {@link SectionLinks}. */
export interface SectionLinksProps {
  /** The sections that are on the page now, in page order. */
  readonly sections: readonly Section[];
}

/**
 * A short list of links to the sections of this page.
 *
 * Back and Forward between sections stay on the page: when the address
 * names one of these sections after such a step, focus moves to it.
 *
 * @param props - See {@link SectionLinksProps}.
 * @returns A `nav` named "On this page".
 */
export function SectionLinks(props: SectionLinksProps): JSX.Element {
  const { sections } = props;

  useEffect(() => {
    const onPopState = (): void => {
      const named = sections.find(
        (section) => sectionHref(section.id) === window.location.hash,
      );
      if (named !== undefined) {
        goToSection(named.id);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [sections]);

  return (
    <nav class="section-links" aria-label="On this page">
      <p class="section-links__label" aria-hidden="true">
        On this page
      </p>
      <ul>
        {sections.map((section) => (
          <li key={section.id}>
            <a
              href={sectionHref(section.id)}
              onClick={(event) => {
                follow(event, section.id);
              }}
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
