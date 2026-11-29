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
import { keyKind, smokeSettings } from "../../live/settings";

const PROJECT = "https://abcdefgh.supabase.co";
const LINK = `${PROJECT}/auth/v1/verify?token=synthetic&type=signup&redirect_to=http://localhost:4175/welcome/verify`;
const RESET_LINK = LINK.replace("type=signup", "type=recovery");

/** A token shaped like an older project's key, with a role inside. */
function legacyKey(role: string): string {
  const part = (value: object) =>
    btoa(JSON.stringify(value)).replaceAll("=", "").replaceAll("+", "-");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part({ iss: "supabase", role })}.synthetic`;
}

describe("what kind of key a key is", () => {
  it("is publishable for the new publishable form and for an anon token", () => {
    expect(keyKind("sb_publishable_synthetic")).toBe("publishable");
    expect(keyKind(legacyKey("anon"))).toBe("publishable");
  });

  it("is secret for the new secret form and for a token of any other role", () => {
    expect(keyKind("sb_secret_synthetic")).toBe("secret");
    // An older service-role key never says so in plain sight.
    expect(legacyKey("service_role")).not.toContain("service_role");
    expect(keyKind(legacyKey("service_role"))).toBe("secret");
    expect(keyKind(legacyKey("supabase_admin"))).toBe("secret");
  });

  it("is unknown for anything else, which is not good enough to use", () => {
    expect(keyKind("")).toBe("unknown");
    expect(keyKind("local-stack")).toBe("unknown");
    expect(keyKind("eyJ.not-base64-json.x")).toBe("unknown");
  });
});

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

  it("is the local stack however its address is written", () => {
    const found = smokeSettings({
      WARMLY_SMOKE_SUPABASE_URL: "http://localhost:54321/",
    });

    // One spelling, the one the local server issues tokens under.
    expect(found.projectUrl).toBe("http://127.0.0.1:54321");
    expect(found.mailCatcherUrl).toBe("http://127.0.0.1:54324");
  });

  it("takes an https address whatever case its scheme is written in", () => {
    const found = smokeSettings({
      WARMLY_SMOKE_SUPABASE_URL: "HTTPS://abcdefgh.supabase.co",
      WARMLY_SMOKE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
      WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
      WARMLY_SMOKE_LINK_FILE: "/tmp/link",
    });

    expect(found.mailCatcherUrl).toBeUndefined();
  });

  it.each(["http://abcdefgh.supabase.co", "abcdefgh.supabase.co", "https://"])(
    "refuses a hosted project at %s: it is not an https address",
    (url) => {
      expect(() =>
        smokeSettings({
          WARMLY_SMOKE_SUPABASE_URL: url,
          WARMLY_SMOKE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
          WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
          WARMLY_SMOKE_LINK_FILE: "/tmp/link",
        }),
      ).toThrow("must be an https address");
    },
  );

  it("refuses a hosted project with no way to read its mail", () => {
    expect(() =>
      smokeSettings({
        WARMLY_SMOKE_SUPABASE_URL: PROJECT,
        WARMLY_SMOKE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
        WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
      }),
    ).toThrow("WARMLY_SMOKE_LINK_FILE");
  });

  it.each([
    ["a new-style secret key", "sb_secret_synthetic"],
    ["an old-style service-role key", legacyKey("service_role")],
    ["no key", undefined],
    ["something that is not a key", "local-stack"],
  ])(
    "refuses a hosted project given %s, without repeating it",
    (_name, key) => {
      let message = "";
      try {
        smokeSettings({
          WARMLY_SMOKE_SUPABASE_URL: PROJECT,
          WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
          WARMLY_SMOKE_LINK_FILE: "/tmp/link",
          ...(key === undefined ? {} : { WARMLY_SMOKE_PUBLISHABLE_KEY: key }),
        });
      } catch (error) {
        message = String(error);
      }

      expect(message).toContain("is not a publishable key");
      if (key !== undefined) {
        expect(message).not.toContain(key);
      }
    },
  );

  it.each([undefined, "me@example.com"])(
    "refuses a hosted project whose address is %s: every run needs a new one",
    (address) => {
      expect(() =>
        smokeSettings({
          WARMLY_SMOKE_SUPABASE_URL: PROJECT,
          WARMLY_SMOKE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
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

  it("gives the newest link of the kind asked for, and each one only once", async () => {
    const older = LINK.replace("synthetic", "older");
    caught([
      { ID: "c", to: "me@example.test", text: RESET_LINK },
      { ID: "b", to: "me@example.test", text: LINK },
      { ID: "x", to: "someone-else@example.test", text: "not for me" },
      { ID: "a", to: "me@example.test", text: older },
    ]);
    const mailbox = new MailCatcher("http://127.0.0.1:54324", PROJECT);

    // The reset email is newer, and is not what was asked for.
    expect(await mailbox.linkFor("me@example.test", "signup")).toBe(LINK);
    expect(await mailbox.linkFor("me@example.test", "signup")).toBe(older);
    // It is still there for the step that wants it.
    expect(await mailbox.linkFor("me@example.test", "recovery")).toBe(
      RESET_LINK,
    );
  });

  it("says so when the catcher cannot be read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("gone", { status: 502 }))),
    );
    const mailbox = new MailCatcher("http://127.0.0.1:54324", PROJECT);

    await expect(mailbox.linkFor("me@example.test", "signup")).rejects.toThrow(
      "The mail catcher answered 502",
    );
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

    const waiting = mailbox.linkFor("me@example.com", "signup");
    await vi.waitFor(() => {
      expect(said).toHaveBeenCalled();
    });
    // The wrong email's link first: it is refused, in words, and wiped.
    await writeFile(file, `${RESET_LINK}\n`);
    await vi.waitFor(async () => {
      expect(await readFile(file, "utf8")).toBe("");
    });
    await writeFile(file, `  ${LINK}\n`);

    expect(await waiting).toBe(LINK);
    expect(await readFile(file, "utf8")).toBe("");
    // The person is told which email, and the link is never echoed.
    const shown = said.mock.calls.map((call) => String(call[0])).join("");
    expect(shown).toContain("me@example.com");
    expect(shown).toContain("confirm your address");
    expect(shown).toContain("That link is not the one to confirm your address");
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
          WARMLY_SMOKE_PUBLISHABLE_KEY: "sb_publishable_synthetic",
          WARMLY_SMOKE_ADDRESS: "me+{tag}@example.com",
          WARMLY_SMOKE_LINK_FILE: "/tmp/link",
        }),
      ),
    ).toBeInstanceOf(PastedLinks);
  });
});
