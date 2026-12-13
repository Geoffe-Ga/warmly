import { cleanup, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { act } from "preact/test-utils";

import { ApiError } from "../../../src/api/client";
import { AuthError } from "../../../src/auth/auth-client";
import { CREEKMASONS_RETURN_PATH } from "../../../src/auth/creekmasons-account";

import {
  ACCOUNT,
  creekmasonsServices,
  heading,
  renderApp,
  setUpKeys,
  testServices,
} from "./helpers";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

describe("the sign-in screen signs in with Creekmasons only (ADR-0019)", () => {
  it("leaves for the account app when asked", async () => {
    const { services, left } = creekmasonsServices();
    await renderApp("/sign-in", services);

    await userEvent.click(
      screen.getByRole("button", {
        name: "Continue with your Creekmasons account",
      }),
    );

    expect(left).toEqual([CREEKMASONS_RETURN_PATH]);
  });

  it("says Warmly uses the Creekmasons account and the journal stays encrypted here", async () => {
    const { services } = creekmasonsServices();
    await renderApp("/sign-in", services);

    expect(
      screen.getByText(/Warmly uses your Creekmasons account/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Your journal stays encrypted on this\s+device/),
    ).toBeTruthy();
    expect(
      screen.getByText(/only this device or your\s+recovery key can open/),
    ).toBeTruthy();
  });

  it("asks for no email or password of its own", async () => {
    const { services } = creekmasonsServices();
    await renderApp("/sign-in", services);

    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByLabelText(/Password/)).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("says signing in is unavailable in a build without it", async () => {
    await renderApp("/sign-in");

    expect(heading().textContent).toBe("Sign in");
    expect(screen.getByText(/isn't available in this version/)).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "Continue with your Creekmasons account",
      }),
    ).toBeNull();
  });
});

describe("coming back from the account app", () => {
  it("signs in and, for a new account, makes its recovery key", async () => {
    const { services } = creekmasonsServices();
    services.creekmasons.begin();

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    await waitFor(() => {
      expect(heading().textContent).toBe("Save your recovery key");
    });
    expect(services.session.state).toBe("signed_in_locked");
  });

  it("goes to unlock on a device that already has the keys", async () => {
    const { services } = creekmasonsServices();
    await setUpKeys(services.vault);
    services.vault.lock();
    services.creekmasons.begin();

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    await waitFor(() => {
      expect(heading().textContent).toBe("Warmly is locked");
    });
  });

  it("has nothing to finish when this browser did not start a sign-in", async () => {
    const { services } = creekmasonsServices();

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    });
    expect(services.session.state).toBe("signed_out");
  });

  it("says so when the account app sent the person back signed out, and can try again", async () => {
    const { services, left } = creekmasonsServices();
    services.creekmasons.begin();
    sessionStorage.removeItem("warmly.fake.creekmasons.session");

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(
        /didn't sign you in/,
      );
    });
    left.length = 0;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(left).toEqual([CREEKMASONS_RETURN_PATH]);
  });

  it("explains a Clerk that cannot be reached", async () => {
    const { services } = creekmasonsServices();
    services.creekmasons.begin();
    vi.spyOn(services.creekmasons, "finish").mockRejectedValue(
      new AuthError("offline"),
    );

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(
        /Check your connection/,
      );
    });
  });

  it("says a plan that leaves Warmly out once, with where to read more, and offers no retry", async () => {
    const { services } = creekmasonsServices();
    services.creekmasons.begin();
    // What the API client does when the server refuses the plan.
    vi.spyOn(services.vault, "hasKeysOnThisDevice").mockImplementation(() => {
      services.plan.report();
      return Promise.reject(new ApiError("plan_required"));
    });

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toMatch(
        /plan doesn't include Warmly/,
      );
    });
    expect(document.body.textContent.match(/doesn't include Warmly/g)).toEqual([
      "doesn't include Warmly",
    ]);
    expect(
      screen
        .getByRole("link", { name: "What this means" })
        .getAttribute("href"),
    ).toBe("/plan");
    // Signing in again would be refused the same way.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toBeTruthy();
    expect(services.session.state).toBe("signed_out");
  });

  it("says what it is doing once while it signs in", async () => {
    const { services } = creekmasonsServices();
    services.creekmasons.begin();
    vi.spyOn(services.creekmasons, "finish").mockReturnValue(
      new Promise(() => undefined),
    );

    await renderApp(CREEKMASONS_RETURN_PATH, services);

    expect(screen.getByText("Signing you in…")).toBeTruthy();
    expect(document.body.textContent.match(/signing/gi)).toHaveLength(1);
  });

  it("says it is off in a build without it", async () => {
    await renderApp(CREEKMASONS_RETURN_PATH);
    expect(screen.getByText(/isn't available in this version/)).toBeTruthy();
  });
});

describe("a plan that leaves Warmly out", () => {
  it("has a page of fixed words that links to the plans, and names none", async () => {
    const { services } = creekmasonsServices();
    await renderApp("/plan", services);

    expect(heading().textContent).toBe("Your plan doesn't include Warmly");
    const link = screen.getByRole("link", { name: "See the Workshop plans" });
    expect(link.getAttribute("href")).toBe(
      "https://auth.creekmasons.example/pricing",
    );
    expect(document.body.textContent).not.toMatch(/\$|€|£|per month/);
  });

  it("says it once on its own page: the heading, with no line from the shell above it", async () => {
    const services = testServices("signed_out");
    await services.auth.signIn(ACCOUNT.email, ACCOUNT.password);
    await setUpKeys(services.vault);
    services.session.signIn();
    services.session.unlock();
    services.plan.report();

    await renderApp("/plan", services);

    expect(heading().textContent).toBe("Your plan doesn't include Warmly");
    expect(document.body.textContent.match(/doesn't include Warmly/g)).toEqual([
      "doesn't include Warmly",
    ]);
    // The shell's link would only lead back to this page.
    expect(screen.queryByRole("link", { name: "What this means" })).toBeNull();
    expect(screen.getByText(/still saved on this device/)).toBeTruthy();
  });

  it("has no link to plans in a build without Creekmasons", async () => {
    await renderApp("/plan");
    expect(
      screen.queryByRole("link", { name: "See the Workshop plans" }),
    ).toBeNull();
  });

  it("is not said by the shell to someone who is signed out: the line is about a device that syncs", async () => {
    const { services } = creekmasonsServices();
    await renderApp("/sign-in", services);

    act(() => {
      services.plan.report();
    });

    expect(services.session.state).toBe("signed_out");
    expect(screen.queryByText(/plan doesn't include Warmly/)).toBeNull();
  });

  it("is said on every screen while the server refuses the plan, and goes once it no longer does", async () => {
    const services = testServices("signed_out");
    await services.auth.signIn(ACCOUNT.email, ACCOUNT.password);
    await setUpKeys(services.vault);
    services.session.signIn();
    services.session.unlock();
    await renderApp("/", services);
    expect(screen.queryByText(/plan doesn't include Warmly/)).toBeNull();

    act(() => {
      services.plan.report();
    });
    const notice = await screen.findByText(/plan doesn't include Warmly/);
    expect(notice.closest("[role=status]")).not.toBeNull();
    expect(screen.getByRole("link", { name: "What this means" })).toBeTruthy();

    act(() => {
      services.plan.clear();
    });
    await waitFor(() => {
      expect(screen.queryByText(/plan doesn't include Warmly/)).toBeNull();
    });
  });
});
