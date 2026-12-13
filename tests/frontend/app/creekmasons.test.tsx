import { cleanup, screen, waitFor } from "@testing-library/preact";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { act } from "preact/test-utils";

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

  it("has no link to plans in a build without Creekmasons", async () => {
    await renderApp("/plan");
    expect(
      screen.queryByRole("link", { name: "See the Workshop plans" }),
    ).toBeNull();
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
