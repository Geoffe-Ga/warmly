/**
 * The sign-in smoke test's own helpers: where it points, and how it finds
 * the link in an email (issue 78). The smoke test itself needs a real auth
 * server and is not run here.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MailCatcher,
  PastedLinks,
  linkIn,
  mailboxFor,
} from "../../live/mailbox";
import { smokeSettings } from "../../live/settings";

const PROJECT = "https://abcdefgh.supabase.co";
const LINK = `${PROJECT}/auth/v1/verify?token=synthetic&type=signup&redirect_to=http://localhost:4175/welcome/verify`;

describe("where the smoke test points", () => {
  it("is the local stack when nothing is set", () => {
    expect(smokeSettings({})).toEqual({
      projectUrl: "http://127.0.0.1:54321",
      publishableKey: "local-stack",
      apiOrigin: "http://127.0.0.1:8000",
      mailCatcherUrl: "http://127.0.0.1:54324",
      linkFile: undefined,
      addressPattern: "smoke-{tag}@example.test",
    });
  });

  it("is a hosted project when one is named, with links pasted by a person", () => {
    const found = smokeSettings({
      WARMLY_SMOKE_SUPABASE_URL: `${PROJECT}/`,
      WARMLY_SMOKE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
      WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
      WARMLY_SMOKE_LINK_FILE: "/tmp/link",
      WARMLY_SMOKE_API_ORIGIN: "http://127.0.0.1:8000/",
    });

    expect(found).toEqual({
      projectUrl: PROJECT,
      publishableKey: "sb_publishable_synthetic",
      apiOrigin: "http://127.0.0.1:8000",
      mailCatcherUrl: undefined,
      linkFile: "/tmp/link",
      addressPattern: "me+{tag}@example.com",
    });
  });

  it("refuses a hosted project with no way to read its mail", () => {
    expect(() =>
      smokeSettings({
        WARMLY_SMOKE_SUPABASE_URL: PROJECT,
        WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
      }),
    ).toThrow("WARMLY_SMOKE_LINK_FILE");
  });

  it.each([undefined, "me@example.com"])(
    "refuses a hosted project whose address is %s: every run needs a new one",
    (address) => {
      expect(() =>
        smokeSettings({
          WARMLY_SMOKE_SUPABASE_URL: PROJECT,
          WARMLY_SMOKE_LINK_FILE: "/tmp/link",
          ...(address === undefined ? {} : { WARMLY_SMOKE_ADDRESS: address }),
        }),
      ).toThrow("{tag}");
    },
  );
});

describe("finding the link in an email", () => {
  it("reads it from plain text, up to the space after it", () => {
    expect(linkIn(`Confirm ( ${LINK} ) now`, PROJECT)).toBe(LINK);
  });

  it("reads it from HTML, where ampersands are written as entities", () => {
    const html = `<a href="${LINK.replaceAll("&", "&amp;")}">Confirm</a>`;

    expect(linkIn(html, PROJECT)).toBe(LINK);
  });

  it("reads one that is the whole text", () => {
    expect(linkIn(LINK, PROJECT)).toBe(LINK);
  });

  it("finds none for another project, or for another page of this one", () => {
    expect(linkIn(LINK, "https://other.supabase.co")).toBeUndefined();
    expect(linkIn(`${PROJECT}/dashboard`, PROJECT)).toBeUndefined();
    expect(linkIn("", PROJECT)).toBeUndefined();
  });
});

describe("the local mail catcher", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function caught(messages: { ID: string; to: string; text: string }[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string) => {
        const one = messages.find((each) => input.endsWith(`/${each.ID}`));
        const body =
          one === undefined
            ? {
                messages: messages.map((each) => ({
                  ID: each.ID,
                  To: [{ Address: each.to }],
                })),
              }
            : { HTML: "", Text: one.text };
        return Promise.resolve(new Response(JSON.stringify(body)));
      }),
    );
  }

  it("gives the newest link sent to the address, and each one only once", async () => {
    const older = LINK.replace("synthetic", "older");
    caught([
      { ID: "b", to: "me@example.test", text: LINK },
      { ID: "x", to: "someone-else@example.test", text: "not for me" },
      { ID: "a", to: "me@example.test", text: older },
    ]);
    const mailbox = new MailCatcher("http://127.0.0.1:54324", PROJECT);

    expect(await mailbox.linkFor("me@example.test")).toBe(LINK);
    expect(await mailbox.linkFor("me@example.test")).toBe(older);
  });
});

describe("links pasted by a person", () => {
  let folder: string | undefined;

  afterEach(async () => {
    if (folder !== undefined) {
      await rm(folder, { recursive: true });
      folder = undefined;
    }
  });

  it("are read from the file once they appear, and then wiped from it", async () => {
    folder = await mkdtemp(join(tmpdir(), "warmly-smoke-"));
    const file = join(folder, "link");
    const said = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const mailbox = new PastedLinks(file, PROJECT);

    const waiting = mailbox.linkFor("me@example.com", "confirm your address");
    await vi.waitFor(() => {
      expect(said).toHaveBeenCalled();
    });
    await writeFile(file, `  ${LINK}\n`);

    expect(await waiting).toBe(LINK);
    expect(await readFile(file, "utf8")).toBe("");
    // The person is told which email, and the link is never echoed.
    const shown = said.mock.calls.map((call) => String(call[0])).join("");
    expect(shown).toContain("me@example.com");
    expect(shown).toContain("confirm your address");
    expect(shown).not.toContain("token=");
  });
});

describe("choosing where links come from", () => {
  it("is the catcher for the local stack, and pasted links otherwise", () => {
    expect(mailboxFor(smokeSettings({}))).toBeInstanceOf(MailCatcher);
    expect(
      mailboxFor(
        smokeSettings({
          WARMLY_SMOKE_SUPABASE_URL: PROJECT,
          WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
          WARMLY_SMOKE_LINK_FILE: "/tmp/link",
        }),
      ),
    ).toBeInstanceOf(PastedLinks);
  });
});
