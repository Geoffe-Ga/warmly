/**
 * Anthropic, called from the browser with the person's own key (PRD
 * AI-001 to AI-006, AI-014, AI-018; AC-15; ADR-0007).
 *
 * One request in, one answer or one named failure out. The adapter never
 * tries again. What it returns is unchecked: the gateway runs the app's
 * own checks on it (ADR-0008).
 *
 * The key is asked for when a request is sent, goes in the `x-api-key`
 * header and nowhere else, and is not kept.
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
  parsedAnswer,
  sendOnce,
  type ReadKey,
} from "./request";

const SETTINGS = PROVIDERS.anthropic;

const OK = 200;
const BAD_REQUEST = 400;

/**
 * What each refusal by status means. 402 is a billing problem and 429 a
 * rate limit or a monthly cap: both are the account reaching a limit. 413
 * is a request too large to accept. 529 is Anthropic being overloaded,
 * which is the provider's problem like any other status not listed.
 */
const BY_STATUS: Readonly<Record<number, AiErrorKind>> = {
  401: "invalid_credential",
  402: "rate_limited",
  403: "invalid_credential",
  408: "timeout",
  413: "too_large",
  429: "rate_limited",
};

/**
 * How Anthropic's message begins when a spend limit the person set has
 * been reached. It answers that with a `400`, the status of a request
 * that is wrong, so the status alone cannot tell the two apart.
 */
export const USAGE_LIMIT_OPENING =
  "You have reached your specified API usage limits";

/**
 * Name a response that is not an answer, from its status.
 *
 * @param status - The HTTP status.
 * @returns The kind of failure. Anything not known is `provider_error`,
 *   which promises nothing about the key or the connection.
 */
export function failureFor(status: number): AiErrorKind {
  return BY_STATUS[status] ?? "provider_error";
}

/**
 * Whether a `400` is a spend limit the person set, not a request that is
 * wrong.
 *
 * This is the one place a provider's error text is looked at. It is
 * compared with one fixed opening and then dropped: it is never kept,
 * shown or put in an error.
 */
async function usageLimitReached(response: Response): Promise<boolean> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return false;
  }
  const error = isRecord(body) ? body["error"] : undefined;
  const message = isRecord(error) ? error["message"] : undefined;
  return typeof message === "string" && message.startsWith(USAGE_LIMIT_OPENING);
}

/**
 * Take the one JSON answer out of a response body.
 *
 * Anthropic's own account of the response is read first (ADR-0007): only
 * a response that ended by itself has an answer. A refusal "might not
 * match your schema" and a cut-off answer may be incomplete, so neither
 * is used at all. The model's thinking is not the answer and is not read.
 *
 * @param body - The parsed body of a `200` response.
 * @returns The answer, parsed and unchecked.
 * @throws `MalformedResponseError` for a response that is refused, cut
 *   off, not in the documented shape or not JSON.
 */
export function answerIn(body: unknown): unknown {
  if (!isRecord(body)) {
    throw new MalformedResponseError("response");
  }
  if (body["stop_reason"] === "refusal") {
    throw new MalformedResponseError("response.refusal");
  }
  if (body["stop_reason"] !== "end_turn") {
    throw new MalformedResponseError("response.stop_reason");
  }
  const content = body["content"];
  if (!Array.isArray(content)) {
    throw new MalformedResponseError("response.content");
  }
  const texts = content
    .filter(isRecord)
    .filter((block) => block["type"] === "text");
  if (texts.length !== 1) {
    throw new MalformedResponseError("response.content.text");
  }
  return parsedAnswer(texts[0]?.["text"], "response.content.text");
}

/** The Anthropic adapter. Only the gateway may hold one. */
export class AnthropicProvider implements AIProvider {
  readonly id = "anthropic" as const;
  readonly name = SETTINGS.name;
  readonly #readKey: ReadKey;

  /**
   * @param readKey - Gives the person's saved Anthropic key when a
   *   request is about to be sent.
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
    const { instructions, material, schema } = asked(prompt);
    const response = await sendOnce({
      endpoint: SETTINGS.endpoint,
      headers: { ...SETTINGS.fixedHeaders, "x-api-key": key },
      // No `temperature`, `top_p` or `top_k`: this API version refuses
      // them. No `thinking` either: the model decides that for itself.
      body: {
        ...SETTINGS.fixedBody,
        model: SETTINGS.model,
        max_tokens: APP_MAX_OUTPUT_TOKENS,
        system: instructions,
        messages: [{ role: "user", content: material }],
        output_config: { format: { type: "json_schema", schema } },
      },
      signal,
    });
    if (response.status === OK) {
      return answerIn(await jsonOf(response));
    }
    if (
      response.status === BAD_REQUEST &&
      (await usageLimitReached(response))
    ) {
      throw new AiError("rate_limited");
    }
    await discard(response);
    throw new AiError(failureFor(response.status));
  }
}
