/**
 * What every real provider adapter does the same way (PRD AI-001 to
 * AI-006, AI-014 to AI-018; ADR-0007).
 *
 * Putting a prompt into words, sizing it without the network, and sending
 * one request and no more. Only the adapters import this module, and only
 * the gateway imports an adapter.
 *
 * Nothing here reads, keeps or shows a provider's own error text: a
 * failure is named by kind (`errors.ts`) and nothing else.
 */
import { MalformedResponseError } from "../contracts";
import { AiError } from "../errors";
import { alternativesTexts } from "../prompts/alternatives";
import { cardsTexts } from "../prompts/cards";
import { reflectTexts } from "../prompts/reflect";
import type { AiPrompt, ConfigCheck } from "../provider";
import { ANSWER_FORMS, type JsonSchema } from "./schemas";

/**
 * Gives the person's saved key for this provider when a request is about
 * to be sent, or `undefined` when there is none. An adapter asks once per
 * request and keeps nothing.
 */
export type ReadKey = () => Promise<string | undefined>;

/** A prompt in the words a provider is sent, and the form asked for. */
export interface Asked {
  /** The app's instructions. Nothing the person wrote is in here. */
  readonly instructions: string;
  /** One JSON document holding everything the person wrote. */
  readonly material: string;
  /** A short name for the form of the answer. */
  readonly name: string;
  /** The form of the answer. */
  readonly schema: JsonSchema;
}

/**
 * Put a prompt into the words every provider is sent.
 *
 * @param prompt - What the gateway made from the request.
 * @returns The two texts and the form of the answer.
 */
export function asked(prompt: AiPrompt): Asked {
  const form = ANSWER_FORMS[prompt.kind];
  switch (prompt.kind) {
    case "reflect":
      return { ...reflectTexts(prompt), ...form };
    case "cards":
      return { ...cardsTexts(prompt), ...form };
    case "segment-alternatives":
      return { ...alternativesTexts(prompt), ...form };
  }
}

/**
 * How many bytes of text are counted as one token. Real tokenisers give
 * about four characters of English to a token and fewer in other
 * scripts; counting three bytes to a token errs on the side of calling a
 * request larger than it is, which is the safe side (decision D-18).
 */
export const BYTES_PER_TOKEN = 3;

/**
 * Estimate how many tokens a text carries, on the device.
 *
 * @param text - Any text.
 * @returns The estimate. Makes no network call.
 */
export function tokensIn(text: string): number {
  return Math.ceil(new TextEncoder().encode(text).length / BYTES_PER_TOKEN);
}

/**
 * Estimate how many tokens of the person's writing a prompt carries.
 *
 * The app's own instructions are not counted here: the budget sets
 * `POLICY_RESERVE_TOKENS` aside for them (a test holds every policy
 * within it), so that sizing entries one at a time does not count the
 * instructions once for each.
 *
 * @param prompt - What would be sent.
 * @returns The estimate. Makes no network call.
 */
export function estimateMaterial(prompt: AiPrompt): number {
  return tokensIn(asked(prompt).material);
}

/**
 * Whether a provider can be asked: whether there is a key to ask with.
 * Makes no network call, so it cannot say whether the provider accepts
 * the key; that is learnt from the first request the person sends.
 *
 * @param readKey - Gives the saved key.
 * @returns Ready, or `no_credential`.
 */
export async function keyCheck(readKey: ReadKey): Promise<ConfigCheck> {
  return (await readKey()) === undefined
    ? { ok: false, reason: "no_credential" }
    : { ok: true };
}

/** What a browser calls a request that was stopped or ran out of time. */
const STOPPED = new Set(["AbortError", "TimeoutError"]);

function stopped(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string" &&
    STOPPED.has(error.name)
  );
}

/**
 * Do one step of a request, naming a failure that is not a stop.
 *
 * @param step - The step.
 * @param otherwise - What to call any failure other than a stop.
 * @returns What the step gave.
 * @throws The stop itself, unchanged, so that cancelling is never shown
 *   as an error; `AiError` of the given kind for anything else.
 */
async function named<T>(
  step: () => Promise<T>,
  otherwise: "network" | "invalid_output",
): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (stopped(error)) {
      throw error;
    }
    throw new AiError(otherwise);
  }
}

/** One request to a provider. */
export interface Outgoing {
  /** Where it goes: the provider's one endpoint. */
  readonly endpoint: string;
  /** Every header, the one that carries the key among them. */
  readonly headers: Readonly<Record<string, string>>;
  /** The body, which never holds the key. */
  readonly body: unknown;
  /** Cancels the request. */
  readonly signal: AbortSignal;
}

/**
 * Send one request, once.
 *
 * No cookies are sent or kept, nothing is cached, no redirect is
 * followed and no referrer is given. There is no second attempt.
 *
 * @param outgoing - The request.
 * @returns The provider's response, whatever its status.
 * @throws `AiError("network")` if the provider could not be reached; the
 *   stop itself if the request was cancelled or timed out.
 */
export function sendOnce(outgoing: Outgoing): Promise<Response> {
  return named(
    () =>
      fetch(outgoing.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", ...outgoing.headers },
        body: JSON.stringify(outgoing.body),
        signal: outgoing.signal,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
      }),
    "network",
  );
}

/**
 * Read a response's body as JSON.
 *
 * @param response - A response with a body that should be JSON.
 * @returns The parsed body, unchecked.
 * @throws `AiError("invalid_output")` if it is not JSON; the stop itself
 *   if the request was cancelled while the body was arriving.
 */
export function jsonOf(response: Response): Promise<unknown> {
  return named(() => response.json() as Promise<unknown>, "invalid_output");
}

/**
 * Let go of a response whose body will not be read: a provider's error
 * text is never looked at.
 *
 * @param response - The response.
 */
export async function discard(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Already closed or already stopped: there is nothing to let go of.
  }
}

/**
 * Whether a value is an object with fields, not a list and not `null`.
 *
 * @param value - Anything.
 * @returns Whether its fields can be read.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Parse the text a provider gave as its answer.
 *
 * @param text - What the provider's response holds where the answer's
 *   text should be.
 * @param path - Where that is in the response, for the error.
 * @returns The answer, parsed and unchecked.
 * @throws `MalformedResponseError` if it is not text, or not JSON.
 */
export function parsedAnswer(text: unknown, path: string): unknown {
  if (typeof text !== "string") {
    throw new MalformedResponseError(path);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new MalformedResponseError("answer");
  }
}
