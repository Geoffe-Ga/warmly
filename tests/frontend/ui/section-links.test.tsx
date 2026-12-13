import { cleanup, fireEvent, render, screen } from "@testing-library/preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Card } from "../../../src/ui/components/Card";
import {
  SectionLinks,
  goToSection,
  sectionHref,
} from "../../../src/ui/components/SectionLinks";

const SECTIONS = [
  { id: "first-part", label: "First part" },
  { id: "second-part", label: "Second part" },
] as const;

function Page() {
  return (
    <>
      <SectionLinks sections={SECTIONS} />
      <Card heading="First part" headingId="first-part">
        <p>One.</p>
      </Card>
      <Card heading="Second part" headingId="second-part">
        <p>Two.</p>
      </Card>
    </>
  );
}

beforeEach(() => {
  window.history.replaceState(null, "", "/settings");
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("sectionHref", () => {
  it("is # and the section's fixed name", () => {
    expect(sectionHref("recovery-key")).toBe("#recovery-key");
  });

  it.each([
    "",
    "Recovery-key",
    "recovery key",
    "entry-2026",
    "0f8fad5b-d9cb-469f-a165-70867728950e",
    "a/b",
    "what-i-wrote?",
    "-lead",
    "trail-",
  ])("refuses %j: only fixed lower-case words go in the address", (id) => {
    expect(() => sectionHref(id)).toThrow(/fixed in the source/);
  });
});

describe("SectionLinks", () => {
  it("is a nav named 'On this page' with a real link to each section", () => {
    render(<Page />);

    const nav = screen.getByRole("navigation", { name: "On this page" });
    const links = [...nav.querySelectorAll("a")];

    expect(nav.textContent).toContain("On this page");
    expect(links.map((link) => link.textContent)).toEqual([
      "First part",
      "Second part",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#first-part",
      "#second-part",
    ]);
  });

  it("moves focus to the section's heading and names it in the address, on the same page", () => {
    render(<Page />);

    fireEvent.click(screen.getByRole("link", { name: "Second part" }));

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Second part" }),
    );
    expect(window.location.pathname).toBe("/settings");
    expect(window.location.hash).toBe("#second-part");
  });

  it("adds one history entry for a section, and none for pressing the same link again", () => {
    render(<Page />);
    const before = window.history.length;

    fireEvent.click(screen.getByRole("link", { name: "Second part" }));
    fireEvent.click(screen.getByRole("link", { name: "Second part" }));

    expect(window.history.length).toBe(before + 1);
  });

  it("leaves a click with a modifier key to the browser", () => {
    render(<Page />);

    const handled = !fireEvent.click(
      screen.getByRole("link", { name: "Second part" }),
      { ctrlKey: true },
    );

    expect(handled).toBe(false);
    expect(window.location.hash).toBe("");
  });

  it("moves focus to the section the address names after Back or Forward", () => {
    render(<Page />);
    window.history.replaceState(null, "", "/settings#first-part");

    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "First part" }),
    );
  });

  it("does nothing after Back to an address that names no section of this page", () => {
    render(<Page />);
    window.history.replaceState(null, "", "/settings#somewhere-else");

    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(document.activeElement).toBe(document.body);
  });

  it("stops listening when it leaves the page", () => {
    const { unmount } = render(<Page />);
    unmount();
    window.history.replaceState(null, "", "/settings#first-part");

    expect(() =>
      window.dispatchEvent(new PopStateEvent("popstate")),
    ).not.toThrow();
  });
});

describe("goToSection", () => {
  it("brings the heading to the top of the view where the browser can scroll", () => {
    render(<Page />);
    const heading = screen.getByRole("heading", { name: "Second part" });
    const scrolled = vi.fn();
    heading.scrollIntoView = scrolled;

    goToSection("second-part");

    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("says whether the section is on the page", () => {
    render(<Page />);

    expect(goToSection("first-part")).toBe(true);
    expect(goToSection("not-here")).toBe(false);
  });
});

describe("Card", () => {
  it("gives its heading an id and lets it take focus only when a link goes to it", () => {
    render(
      <>
        <Card heading="Linked" headingId="linked">
          <p>x</p>
        </Card>
        <Card heading="Plain">
          <p>y</p>
        </Card>
      </>,
    );

    const linked = screen.getByRole("heading", { name: "Linked" });
    const plain = screen.getByRole("heading", { name: "Plain" });

    expect(linked.id).toBe("linked");
    expect(linked.getAttribute("tabindex")).toBe("-1");
    expect(plain.hasAttribute("id")).toBe(false);
    expect(plain.hasAttribute("tabindex")).toBe(false);
  });
});
