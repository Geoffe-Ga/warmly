/**
 * How the smoke test gets the link out of an email the auth server sent.
 *
 * Against the local stack it asks the mail catcher. Against a hosted
 * project a person opens the email and pastes the link; the test waits for
 * it to appear in a file that `scripts/smoke-auth.sh` writes.
 *
 * A link is a one-time credential for a synthetic account. It is used once
 * and never printed.
 */
import { readFile, writeFile } from "node:fs/promises";

import type { SmokeSettings } from "./settings";

/** What an emailed link is for, as the auth server names it in the link. */
export type LinkKind = "signup" | "recovery";

/** The same, in words a person can act on. */
const IN_WORDS: Readonly<Record<LinkKind, string>> = {
  signup: "confirm your address",
  recovery: "reset your password",
};

/** Somewhere an emailed link can be read from. */
export interface Mailbox {
  /**
   * Wait for the newest link of one kind sent to an address.
   *
   * @param address - Who the email was sent to.
   * @param kind - What the link is for. A link of another kind is not it.
   * @returns The link.
   * @throws Error if none arrives in time, or the mail cannot be read.
   */
  linkFor(address: string, kind: LinkKind): Promise<string>;
}

const POLL_MS = 500;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Find the auth server's link in the text of an email.
 *
 * @param text - The email's text or HTML.
 * @param projectUrl - The project the link must belong to.
 * @returns The link, or `undefined` if the text holds none for this project.
 */
export function linkIn(text: string, projectUrl: string): string | undefined {
  const start = text.indexOf(`${projectUrl}/auth/v1/verify?`);
  if (start < 0) {
    return undefined;
  }
  const rest = text.slice(start);
  const end = rest.search(/["'<>\s]/);
  // In HTML the address's ampersands are written as entities.
  return (end < 0 ? rest : rest.slice(0, end)).replaceAll("&amp;", "&");
}

/** Whether a link is of a kind, by the `type` the auth server put in it. */
function isOfKind(link: string, kind: LinkKind): boolean {
  return new URL(link).searchParams.get("type") === kind;
}

interface CaughtSummary {
  readonly ID: string;
  readonly To: readonly { readonly Address: string }[];
}

/** Reads mail from the local stack's catcher (Mailpit). */
export class MailCatcher implements Mailbox {
  readonly #url: string;
  readonly #projectUrl: string;
  readonly #seen = new Set<string>();

  /**
   * @param url - The catcher's address.
   * @param projectUrl - The project whose links are wanted.
   */
  constructor(url: string, projectUrl: string) {
    this.#url = url;
    this.#projectUrl = projectUrl;
  }

  async #read<T>(path: string): Promise<T> {
    const response = await fetch(`${this.#url}${path}`);
    if (!response.ok) {
      throw new Error(
        `The mail catcher answered ${String(response.status)}. Is the local stack up?`,
      );
    }
    return (await response.json()) as T;
  }

  async linkFor(address: string, kind: LinkKind): Promise<string> {
    for (let waited = 0; waited < 30_000; waited += POLL_MS) {
      const listed = await this.#read<{ messages: CaughtSummary[] }>(
        "/api/v1/messages?limit=50",
      );
      // Newest first, and never one that was looked at before.
      const unread = listed.messages.filter(
        (each) =>
          !this.#seen.has(each.ID) &&
          each.To.some((to) => to.Address === address),
      );
      for (const next of unread) {
        const message = await this.#read<{ HTML: string; Text: string }>(
          `/api/v1/message/${next.ID}`,
        );
        const link =
          linkIn(message.HTML, this.#projectUrl) ??
          linkIn(message.Text, this.#projectUrl);
        // An email of another kind is left for the step that wants it.
        if (link !== undefined && isOfKind(link, kind)) {
          this.#seen.add(next.ID);
          return link;
        }
      }
      await pause(POLL_MS);
    }
    throw new Error(`No email to ${IN_WORDS[kind]} arrived for ${address}.`);
  }
}

/** Waits for a person to paste the link. */
export class PastedLinks implements Mailbox {
  readonly #file: string;
  readonly #projectUrl: string;

  /**
   * @param file - The file pasted links are written to.
   * @param projectUrl - The project a link must belong to.
   */
  constructor(file: string, projectUrl: string) {
    this.#file = file;
    this.#projectUrl = projectUrl;
  }

  async linkFor(address: string, kind: LinkKind): Promise<string> {
    // Empty the file, then say what is wanted. The wrapper script shows
    // this line to the person and writes what they paste into the file.
    await writeFile(this.#file, "", { mode: 0o600 });
    process.stderr.write(
      `\nWAITING: open the email sent to ${address} to ${IN_WORDS[kind]}, copy the link's address, paste it here and press Enter. What you paste is not shown.\n`,
    );
    for (let waited = 0; waited < 600_000; waited += POLL_MS) {
      const pasted = await readFile(this.#file, "utf8").catch(() => "");
      const link = linkIn(pasted, this.#projectUrl);
      if (link !== undefined) {
        await writeFile(this.#file, "", { mode: 0o600 });
        if (isOfKind(link, kind)) {
          return link;
        }
        process.stderr.write(
          `That link is not the one to ${IN_WORDS[kind]}. Paste the link from the newest email.\n`,
        );
      }
      await pause(POLL_MS);
    }
    throw new Error(
      `No link to ${IN_WORDS[kind]} was pasted for ${address} within ten minutes.`,
    );
  }
}

/**
 * Choose where links come from.
 *
 * @param settings - Where the test runs.
 * @returns The catcher for the local stack, or pasted links otherwise.
 */
export function mailboxFor(settings: SmokeSettings): Mailbox {
  if (settings.mailCatcherUrl !== undefined) {
    return new MailCatcher(settings.mailCatcherUrl, settings.projectUrl);
  }
  return new PastedLinks(settings.linkFile ?? "", settings.projectUrl);
}
