/**
 * OpenAI, called from the browser with the person's own key (PRD AI-001
 * to AI-006, AI-014, AI-018; AC-15; ADR-0007).
 *
 * One request in, one answer or one named failure out. The adapter never
 * tries again and never reads OpenAI's own error text. What it returns is
 * unchecked: the gateway runs the app's own checks on it (ADR-0008).
 *
 * The key is asked for when a request is sent, goes in the
 * `Authorization` header and nowhere else, and is not kept.
 */
import { APP_MAX_OUTPUT_TOKENS, PROVIDERS } from "../config";
import { MalformedResponseError } from "../contracts";
import { AiError, type AiErrorKind } from "../errors";
import type {
  AIProvider,
  AiPrompt,
  Capabilities,
  CardsPrompt,
  ConfigCheck,
  ReflectPrompt,
  SegmentAlternativesPrompt,
} from "../provider";
import {
  asked,
  discard,
  estimateMaterial,
  isRecord,
  jsonOf,
  keyCheck,
  sendOnce,
  type ReadKey,
} from "./request";

const SETTINGS = PROVIDERS.openai;

const OK = 200;

/**
 * What each refusal by status means. 403 is a key that may not do this
 * (or an account that may not use the API where the person is); 429 is a
 * rate limit, a spend limit or an empty balance, which the app does not
 * tell apart because it never reads the body.
 */
const BY_STATUS: Readonly<Record<number, AiErrorKind>> = {
  401: "invalid_credential",
  403: "invalid_credential",
  408: "timeout",
  429: "rate_limited",
};

/**
 * Name a response that is not an answer.
 *
 * @param status - The HTTP status.
 * @returns The kind of failure. Anything not known is `provider_error`,
 *   which promises nothing about the key or the connection.
 */
export function failureFor(status: number): AiErrorKind {
  return BY_STATUS[status] ?? "provider_error";
}

/** The text parts and refusals of every message in a response. */
function messageParts(output: unknown): Record<string, unknown>[] {
  if (!Array.isArray(output)) {
    throw new MalformedResponseError("response.output");
  }
  return output
    .filter(isRecord)
    .filter((item) => item["type"] === "message")
    .flatMap((item) => {
      const content = item["content"];
      if (!Array.isArray(content)) {
        throw new MalformedResponseError("response.output.content");
      }
      return content.filter(isRecord);
    });
}

/**
 * Take the one JSON answer out of a response body.
 *
 * OpenAI's own account of the response is read first (ADR-0007): only a
 * finished response that is not a refusal has an answer. A cut-off answer
 * is not half-used.
 *
 * @param body - The parsed body of a `200` response.
 * @returns The answer, parsed and unchecked.
 * @throws `AiError("provider_error")` for a response OpenAI says failed;
 *   `MalformedResponseError` for one that is cut off, refused, not in the
 *   documented shape or not JSON.
 */
export function answerIn(body: unknown): unknown {
  if (!isRecord(body)) {
    throw new MalformedResponseError("response");
  }
  if (body["status"] === "failed") {
    throw new AiError("provider_error");
  }
  if (body["status"] !== "completed") {
    throw new MalformedResponseError("response.status");
  }
  const parts = messageParts(body["output"]);
  if (parts.some((part) => part["type"] === "refusal")) {
    throw new MalformedResponseError("response.refusal");
  }
  const texts = parts.filter((part) => part["type"] === "output_text");
  const text = texts[0]?.["text"];
  if (texts.length !== 1 || typeof text !== "string") {
    throw new MalformedResponseError("response.output.text");
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new MalformedResponseError("answer");
  }
}

/** The OpenAI adapter. Only the gateway may hold one. */
export class OpenAiProvider implements AIProvider {
  readonly id = "openai" as const;
  readonly name = SETTINGS.name;
  readonly #readKey: ReadKey;

  /**
   * @param readKey - Gives the person's saved OpenAI key when a request
   *   is about to be sent.
   */
  constructor(readKey: ReadKey) {
    this.#readKey = readKey;
  }

  capabilities(): Capabilities {
    return {
      structuredOutput: true,
      cancellation: true,
      maxInputTokens: SETTINGS.modelMaxInputTokens,
      maxOutputTokens: SETTINGS.modelMaxOutputTokens,
    };
  }

  validateConfig(): Promise<ConfigCheck> {
    return keyCheck(this.#readKey);
  }

  estimateTokens(prompt: AiPrompt): number {
    return estimateMaterial(prompt);
  }

  reflect(prompt: ReflectPrompt, signal: AbortSignal): Promise<unknown> {
    return this.#ask(prompt, signal);
  }

  generateCards(prompt: CardsPrompt, signal: AbortSignal): Promise<unknown> {
    return this.#ask(prompt, signal);
  }

  generateSegmentAlternatives(
    prompt: SegmentAlternativesPrompt,
    signal: AbortSignal,
  ): Promise<unknown> {
    return this.#ask(prompt, signal);
  }

  /** Send one request and take the answer out of what comes back. */
  async #ask(prompt: AiPrompt, signal: AbortSignal): Promise<unknown> {
    const key = await this.#readKey();
    if (key === undefined) {
      throw new AiError("no_credential");
    }
    const { instructions, material, name, schema } = asked(prompt);
    const response = await sendOnce({
      endpoint: SETTINGS.endpoint,
      headers: { ...SETTINGS.fixedHeaders, authorization: `Bearer ${key}` },
      body: {
        ...SETTINGS.fixedBody,
        model: SETTINGS.model,
        instructions,
        input: material,
        max_output_tokens: APP_MAX_OUTPUT_TOKENS,
        text: { format: { type: "json_schema", name, schema, strict: true } },
      },
      signal,
    });
    if (response.status !== OK) {
      await discard(response);
      throw new AiError(failureFor(response.status));
    }
    return answerIn(await jsonOf(response));
  }
}
