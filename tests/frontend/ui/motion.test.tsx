/**
 * Motion (issue #159, pick 9 of the look in #154): parts rise on arrival,
 * a picture's lines draw in, the heart beats twice after a save. All of it
 * is CSS; the app only names which of two identical animations to run.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import type { JSX } from "preact";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createSavedBeat,
  SavedBeatContext,
  turn,
  useAnnounceSaved,
  useSavedBeats,
} from "../../../src/app/saved-beat";
import { DRAFT_SAVED } from "../../../src/ui/screens/journal/Compose";
import css from "../../../src/styles.css?raw";
import { heading, renderApp, testServices } from "../app/helpers";

afterEach(() => {
  cleanup();
});

const MOTION = "@media (prefers-reduced-motion: no-preference)";

/** The text of the block that starts at `opening`, braces matched. */
function block(opening: string): string {
  const start = css.indexOf(opening);
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  for (let index = css.indexOf("{", start); index < css.length; index += 1) {
    if (css[index] === "{") {
      depth += 1;
    } else if (css[index] === "}") {
      depth -= 1;
      if (depth === 0) {
        return css.slice(start, index + 1);
      }
    }
  }
  throw new Error(`Unclosed block: ${opening}`);
}

describe("turn", () => {
  it("is nothing before the first time, then a and b in turn", () => {
    expect([0, 1, 2, 3, 4].map(turn)).toEqual([undefined, "a", "b", "a", "b"]);
  });
});

describe("the saved beat", () => {
  it("tells every listener of a save, and stops when asked", () => {
    const beat = createSavedBeat();
    const first = vi.fn();
    const second = vi.fn();
    const stop = beat.subscribe(first);
    beat.subscribe(second);

    beat.announce();
    stop();
    beat.announce();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  function Saver(props: { readonly saved: boolean }): JSX.Element {
    useAnnounceSaved(props.saved);
    return <p>saver</p>;
  }

  function Count(): JSX.Element {
    return <p data-testid="count">{String(useSavedBeats())}</p>;
  }

  it("announces once each time a save succeeds, and never for a screen that opens already saved", () => {
    const beat = createSavedBeat();
    const heard = vi.fn();
    beat.subscribe(heard);
    const show = (saved: boolean): JSX.Element => (
      <SavedBeatContext.Provider value={beat}>
        <Saver saved={saved} />
      </SavedBeatContext.Provider>
    );

    const { rerender } = render(show(true));
    expect(heard).toHaveBeenCalledTimes(0);

    rerender(show(true));
    rerender(show(false));
    expect(heard).toHaveBeenCalledTimes(0);

    rerender(show(true));
    rerender(show(true));
    expect(heard).toHaveBeenCalledTimes(1);

    rerender(show(false));
    rerender(show(true));
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("counts only the saves made since the counter was put on the page", async () => {
    const beat = createSavedBeat();
    beat.announce();

    render(
      <SavedBeatContext.Provider value={beat}>
        <Count />
      </SavedBeatContext.Provider>,
    );
    expect(screen.getByTestId("count").textContent).toBe("0");

    beat.announce();
    await waitFor(() => {
      expect(screen.getByTestId("count").textContent).toBe("1");
    });
  });
});

describe("motion in the app", () => {
  it("marks no arrival on the first screen, then a and b in turn", async () => {
    await renderApp("/", testServices("unlocked"));
    const main = screen.getByRole("main");
    expect(main.hasAttribute("data-arrival")).toBe(false);

    await userEvent.click(screen.getByRole("link", { name: "Journal" }));
    await waitFor(() => {
      expect(main.getAttribute("data-arrival")).toBe("a");
    });
    // Focus is on the heading at once: nothing waits for an animation.
    expect(document.activeElement).toBe(heading());

    await userEvent.click(screen.getByRole("link", { name: "Warmly home" }));
    await waitFor(() => {
      expect(main.getAttribute("data-arrival")).toBe("b");
    });
  });

  it("shows a still, decorative heart beside the app's name", async () => {
    await renderApp("/journal", testServices("unlocked"));
    const link = screen.getByRole("link", { name: "Warmly home" });
    const heart = link.querySelector(".app-heart");

    expect(heart?.getAttribute("class")).toBe("app-heart");
    expect(heart?.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
    expect(link.textContent).toBe("Warmly");
  });

  it("beats the heart after a draft is saved, and not before", async () => {
    await renderApp("/journal/new", testServices("unlocked"));
    const heart = (): string | null | undefined =>
      document.querySelector(".app-heart")?.getAttribute("class");
    const [first] = await screen.findAllByRole("textbox");

    await userEvent.type(first as HTMLElement, "half a thought");
    expect(heart()).toBe("app-heart");

    await waitFor(
      () => {
        expect(screen.getByText(DRAFT_SAVED)).toBeDefined();
      },
      { timeout: 3000 },
    );
    await waitFor(() => {
      expect(heart()).toBe("app-heart app-heart--a");
    });
  });
});

describe("motion styles", () => {
  it("keeps the picked timings as tokens", () => {
    const root = block(":root");

    expect(root).toContain("--rise-duration: 700ms");
    expect(root).toContain("--rise-stagger: 110ms");
    expect(root).toContain("--rise-distance: 0.75rem");
    expect(root).toContain("--draw-duration: 1.8s");
    expect(root).toContain("--beat-duration: 2.2s");
  });

  it("animates only inside the block for people who have not asked for less motion", () => {
    const motion = block(MOTION);
    const outside = css.replace(motion, "");

    expect(motion).toMatch(/animation: rise-a/);
    expect(motion).toMatch(/animation: draw/);
    expect(motion).toMatch(/animation: beat-a/);
    // Outside it: the keyframes themselves, and the rule that switches
    // every animation off for people who asked for less motion.
    expect(outside.match(/animation[\w-]*:[^;]*;/g)).toEqual([
      "animation: none !important;",
    ]);
  });

  it("still switches everything off under reduced motion", () => {
    const reduce = block("@media (prefers-reduced-motion: reduce)");

    expect(reduce).toContain("animation: none !important");
    expect(reduce).toContain("transition: none !important");
  });

  it("changes only opacity, transform and a line's dash offset, so nothing shifts the layout", () => {
    const frames = [...css.matchAll(/@keyframes [\w-]+ \{/g)].map((match) =>
      block(match[0]),
    );
    const properties = frames.flatMap((frame) =>
      [...frame.matchAll(/^\s+([a-z-]+):/gm)].map((match) => match[1]),
    );

    expect(frames).toHaveLength(5);
    expect([...new Set(properties)].sort()).toEqual([
      "opacity",
      "stroke-dashoffset",
      "transform",
    ]);
  });

  it("starts each animation from its hidden state and ends as the page is without it", () => {
    const motion = block(MOTION);

    expect(motion).toMatch(/rise-a var\(--rise-duration\) ease-out backwards/);
    expect(motion).toMatch(/draw var\(--draw-duration\) ease-out backwards/);
    for (const name of ["rise-a", "rise-b", "draw"]) {
      expect(block(`@keyframes ${name} {`)).not.toMatch(/\bto\b|100%/);
    }
  });

  it("has each repeating animation under two names with the same frames", () => {
    const frames = (name: string): string =>
      block(`@keyframes ${name} {`).replace(name, "");

    expect(frames("rise-a")).toBe(frames("rise-b"));
    expect(frames("beat-a")).toBe(frames("beat-b"));
  });

  it("runs nothing for ever", () => {
    expect(css).not.toMatch(/infinite/);
  });
});
