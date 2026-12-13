/**
 * The Anthropic adapter (ADR-0007). Every response here is made up, in
 * the shape Anthropic documents: no test contacts Anthropic, and no real
 * key exists in this repository.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { APP_MAX_OUTPUT_TOKENS, PROVIDERS } from "../../../src/ai/config";
import {
  MalformedResponseError,
  parseAlternatives,
  parseCards,
  parseReflection,
} from "../../../src/ai/contracts";
import { AiError, classifyAiError } from "../../../src/ai/errors";
import { buildManifest, promptFor } from "../../../src/ai/manifest";
import { ALTERNATIVES_POLICY } from "../../../src/ai/prompts/alternatives";
import { CARDS_POLICY } from "../../../src/ai/prompts/cards";
import { PARTIAL_NOTE, REFLECT_POLICY } from "../../../src/ai/prompts/reflect";
import {
  AnthropicProvider,
  USAGE_LIMIT_OPENING,
  answerIn,
  failureFor,
} from "../../../src/ai/providers/anthropic";
import {
  ALTERNATIVES_SCHEMA,
  CARDS_SCHEMA,
  REFLECTION_SCHEMA,
} from "../../../src/ai/providers/schemas";
import { ALTERNATIVES, CARDS, ENTRIES, REFLECT } from "./conformance";
import alternativesOk from "./fixtures/anthropic/alternatives.ok.json";
import cardsOk from "./fixtures/anthropic/cards.ok.json";
import error401 from "./fixtures/anthropic/error.401.json";
import usageLimit from "./fixtures/anthropic/error.usage-limit.json";
import maxTokens from "./fixtures/anthropic/max-tokens.json";
import noText from "./fixtures/anthropic/no-text.json";
import notJson from "./fixtures/anthropic/not-json.json";
import reflectOk from "./fixtures/anthropic/reflect.ok.json";
import refusal from "./fixtures/anthropic/refusal.json";
import twoTexts from "./fixtures/anthropic/two-texts.json";

// A made-up key, built from parts so nothing key-shaped is written down.
const KEY = ["sk", "ant", "CANARY", "adapter", "0123456789"].join("-");
/** Marks text a provider wrote, in the fixtures. */
const PROVIDER_TEXT = "SYNTHETIC-PROVIDER-TEXT";

type Sent = [RequestInfo | URL, RequestInit | undefined];
const network = vi.fn<(...sent: Sent) => Promise<Response>>();

beforeEach(() => {
  network.mockReset();
  vi.stubGlobal("fetch", network);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const REFLECT_PROMPT = promptFor(REFLECT, buildManifest(ENTRIES));
const CARDS_PROMPT = promptFor(CARDS, buildManifest(ENTRIES));
const ALTERNATIVES_PROMPT = promptFor(ALTERNATIVES, buildManifest(ENTRIES));

function provider(): AnthropicProvider {
  return new AnthropicProvider(() => Promise.resolve(KEY));
}

function live(): AbortSignal {
  return new AbortController().signal;
}

/** Ask a Reflect question and give back how it failed. */
async function failure(): Promise<unknown> {
  return provider()
    .reflect(REFLECT_PROMPT, live())
    .then(
      () => {
        throw new Error("The request did not fail");
      },
      (error: unknown) => error,
    );
}

/** The one request that was sent. */
function sent(): {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
} {
  expect(network).toHaveBeenCalledOnce();
  const [url, init] = network.mock.calls[0] ?? [];
  if (init === undefined || typeof init.body !== "string") {
    throw new Error("No request with a body was sent");
  }
  return {
    url: String(url),
    init,
    body: JSON.parse(init.body) as Record<string, unknown>,
  };
}

describe("what the Anthropic adapter sends (AI-003, SEC-008; ADR-0007)", () => {
  it("sends one request to Anthropic's endpoint, with its version and its switch for browsers", async () => {
    network.mockResolvedValue(Response.json(reflectOk));
    const signal = live();

    await provider().reflect(REFLECT_PROMPT, signal);

    const { url, init } = sent();
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    expect(init.signal).toBe(signal);
    expect(init.headers).toEqual({
      "content-type": "application/json",
      "anthropic-version": "2026-10-21",
      "anthropic-dangerous-direct-browser-access": "true",
      "x-api-key": KEY,
    });
  });

  it("puts the key in the x-api-key header and nowhere else", async () => {
    network.mockResolvedValue(Response.json(reflectOk));

    await provider().reflect(REFLECT_PROMPT, live());

    const { url, init } = sent();
    expect(url).not.toContain(KEY);
    expect(init.body).not.toContain(KEY);
    expect(JSON.stringify(init.headers).split(KEY)).toHaveLength(2);
  });

  it("sends the app's instructions, the material and the form, and nothing else", async () => {
    network.mockResolvedValue(Response.json(reflectOk));

    await provider().reflect(REFLECT_PROMPT, live());

    const { body } = sent();
    // No sampling settings: this API version refuses them (ADR-0007).
    expect(Object.keys(body).sort()).toEqual([
      "max_tokens",
      "messages",
      "model",
      "output_config",
      "system",
    ]);
    expect(body).toMatchObject({
      model: PROVIDERS.anthropic.model,
      max_tokens: APP_MAX_OUTPUT_TOKENS,
      system: REFLECT_POLICY,
      output_config: {
        format: { type: "json_schema", schema: REFLECTION_SCHEMA },
      },
    });
    const messages = body["messages"] as { role: string; content: string }[];
    expect(messages).toHaveLength(1);
    expect(messages[0]?.role).toBe("user");
    const material = JSON.parse(messages[0]?.content ?? "") as {
      entries: { name: string }[];
      question: string;
    };
    expect(material.entries.map((entry) => entry.name)).toEqual(["E1", "E2"]);
    expect(material.question).toBe(REFLECT.question);
  });

  it("says so when only part of the journal was sent (AC-09)", async () => {
    network.mockResolvedValue(Response.json(reflectOk));

    await provider().reflect({ ...REFLECT_PROMPT, partial: true }, live());

    expect(sent().body["system"]).toBe(`${REFLECT_POLICY}\n\n${PARTIAL_NOTE}`);
  });

  it.each([
    ["cards", CARDS_POLICY, CARDS_SCHEMA, cardsOk],
    ["alternatives", ALTERNATIVES_POLICY, ALTERNATIVES_SCHEMA, alternativesOk],
  ] as const)(
    "asks for %s with their own instructions and form",
    async (name, policy, schema, answer) => {
      network.mockResolvedValue(Response.json(answer));

      await (name === "cards"
        ? provider().generateCards(CARDS_PROMPT, live())
        : provider().generateSegmentAlternatives(ALTERNATIVES_PROMPT, live()));

      expect(sent().body).toMatchObject({
        system: policy,
        output_config: { format: { type: "json_schema", schema } },
      });
    },
  );

  it("sends nothing without a key", async () => {
    const anthropic = new AnthropicProvider(() => Promise.resolve(undefined));

    expect(await anthropic.validateConfig()).toEqual({
      ok: false,
      reason: "no_credential",
    });
    await expect(
      anthropic.reflect(REFLECT_PROMPT, live()),
    ).rejects.toMatchObject({ kind: "no_credential" });
    expect(network).not.toHaveBeenCalled();
  });

  it("sizes a request on the device and reports the model's limits", () => {
    const anthropic = provider();

    expect(anthropic.estimateTokens(REFLECT_PROMPT)).toBeGreaterThan(0);
    expect(anthropic.capabilities()).toEqual({
      structuredOutput: true,
      cancellation: true,
      maxInputTokens: 1_000_000,
      maxOutputTokens: 128_000,
    });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("what the Anthropic adapter returns (AI-007; ADR-0008)", () => {
  it.each([
    ["a Reflect answer", reflectOk, parseReflection],
    ["cards", cardsOk, parseCards],
    ["other wordings", alternativesOk, parseAlternatives],
  ] as const)(
    "takes %s out of the response, leaving the model's thinking unread",
    (_name, body, parse) => {
      const answer = answerIn(body);

      expect(() => parse(answer)).not.toThrow();
    },
  );
});

describe("how the Anthropic adapter fails (AI-014, AI-017; AC-15)", () => {
  it.each([
    [401, "invalid_credential"],
    [403, "invalid_credential"],
    [402, "rate_limited"],
    [429, "rate_limited"],
    [408, "timeout"],
    [413, "too_large"],
    [400, "provider_error"],
    [404, "provider_error"],
    [500, "provider_error"],
    [529, "provider_error"],
  ] as const)("a %i is named %s", async (status, kind) => {
    expect(failureFor(status)).toBe(kind);
    network.mockResolvedValue(Response.json(error401, { status }));

    const error = await failure();

    expect(error).toBeInstanceOf(AiError);
    expect(classifyAiError(error)).toBe(kind);
    // One attempt: the adapter never tries again.
    expect(network).toHaveBeenCalledOnce();
  });

  it("a spend limit the person set is a limit, though Anthropic answers it with a 400", async () => {
    expect(usageLimit.error.message.startsWith(USAGE_LIMIT_OPENING)).toBe(true);
    network.mockResolvedValue(Response.json(usageLimit, { status: 400 }));

    const error = await failure();

    expect(classifyAiError(error)).toBe("rate_limited");
    expect(`${String(error)} ${JSON.stringify(error)}`).not.toContain(
      PROVIDER_TEXT,
    );
    expect(network).toHaveBeenCalledOnce();
  });

  it.each([
    ["is not JSON", new Response("<html>", { status: 400 })],
    ["has no error", Response.json({ type: "error" }, { status: 400 })],
    [
      "has no message",
      Response.json(
        { error: { type: "invalid_request_error" } },
        { status: 400 },
      ),
    ],
    ["is a list", Response.json([USAGE_LIMIT_OPENING], { status: 400 })],
  ])(
    "a 400 whose body %s is the provider's problem",
    async (_name, response) => {
      network.mockResolvedValue(response);

      expect(classifyAiError(await failure())).toBe("provider_error");
    },
  );

  it("never carries Anthropic's own error text or the key in a failure", async () => {
    network.mockResolvedValue(Response.json(error401, { status: 401 }));

    const error = await failure();

    const shown = `${String(error)} ${JSON.stringify(error)}`;
    expect(shown).not.toContain(PROVIDER_TEXT);
    expect(shown).not.toContain("x-api-key");
    expect(shown).not.toContain(KEY);
  });

  it.each([
    ["a refusal", refusal, "response.refusal"],
    ["an answer that was cut off", maxTokens, "response.stop_reason"],
    ["text that is not JSON", notJson, "answer"],
    ["two texts", twoTexts, "response.content.text"],
    ["thinking and no text", noText, "response.content.text"],
    ["no content list", { stop_reason: "end_turn" }, "response.content"],
    [
      "a text block with no text",
      { stop_reason: "end_turn", content: [{ type: "text" }] },
      "response.content.text",
    ],
    ["a body that is not an object", ["end_turn"], "response"],
  ] as const)("%s is no answer at all", async (_name, body, path) => {
    network.mockResolvedValue(Response.json(body));

    const error = await failure();

    expect(error).toBeInstanceOf(MalformedResponseError);
    expect(error).toMatchObject({ path });
    expect(classifyAiError(error)).toBe("invalid_output");
    expect(String(error)).not.toContain(PROVIDER_TEXT);
    expect(network).toHaveBeenCalledOnce();
  });

  it("not reaching Anthropic is a network failure, tried once", async () => {
    // What a browser gives when the provider refuses the page the answer,
    // as it does for an organization that may not call it from a browser.
    network.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(classifyAiError(await failure())).toBe("network");
    expect(network).toHaveBeenCalledOnce();
  });

  it("a stopped request is passed on as it is", async () => {
    const stop = new DOMException("The request was stopped", "AbortError");
    network.mockRejectedValue(stop);

    expect(await failure()).toBe(stop);
  });
});
