/**
 * The OpenAI adapter (ADR-0007). Every response here is made up, in the
 * shape OpenAI documents: no test contacts OpenAI, and no real key exists
 * in this repository.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  APP_MAX_OUTPUT_TOKENS,
  POLICY_RESERVE_TOKENS,
  PROVIDERS,
} from "../../../src/ai/config";
import {
  CARD_TYPES,
  EVIDENCE_KINDS,
  MalformedResponseError,
  SEGMENT_CATEGORIES,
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
  OpenAiProvider,
  answerIn,
  failureFor,
} from "../../../src/ai/providers/openai";
import { discard, tokensIn } from "../../../src/ai/providers/request";
import {
  ALTERNATIVES_SCHEMA,
  ANSWER_FORMS,
  CARDS_SCHEMA,
  REFLECTION_SCHEMA,
  type JsonSchema,
} from "../../../src/ai/providers/schemas";
import { ALTERNATIVES, CARDS, ENTRIES, REFLECT } from "./conformance";
import alternativesOk from "./fixtures/openai/alternatives.ok.json";
import cardsOk from "./fixtures/openai/cards.ok.json";
import error401 from "./fixtures/openai/error.401.json";
import failed from "./fixtures/openai/failed.json";
import incomplete from "./fixtures/openai/incomplete.json";
import noMessage from "./fixtures/openai/no-message.json";
import notJson from "./fixtures/openai/not-json.json";
import reflectOk from "./fixtures/openai/reflect.ok.json";
import refusal from "./fixtures/openai/refusal.json";
import twoTexts from "./fixtures/openai/two-texts.json";

// A made-up key, built from parts so nothing key-shaped is written down.
const KEY = ["sk", "CANARY", "adapter", "0123456789"].join("-");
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

function provider(): OpenAiProvider {
  return new OpenAiProvider(() => Promise.resolve(KEY));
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

describe("what the OpenAI adapter sends (AI-003, SEC-008; ADR-0007)", () => {
  it("sends one request to OpenAI's endpoint, as ADR-0007 records", async () => {
    network.mockResolvedValue(Response.json(reflectOk));
    const signal = live();

    await provider().reflect(REFLECT_PROMPT, signal);

    const { url, init } = sent();
    expect(url).toBe("https://api.openai.com/v1/responses");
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
      authorization: `Bearer ${KEY}`,
    });
  });

  it("puts the key in the Authorization header and nowhere else", async () => {
    network.mockResolvedValue(Response.json(reflectOk));

    await provider().reflect(REFLECT_PROMPT, live());

    const { url, init } = sent();
    expect(url).not.toContain(KEY);
    expect(init.body).not.toContain(KEY);
    expect(JSON.stringify(init.headers).split(KEY)).toHaveLength(2);
  });

  it("sends the app's instructions, the material and the fixed settings, and nothing else", async () => {
    network.mockResolvedValue(Response.json(reflectOk));

    await provider().reflect(REFLECT_PROMPT, live());

    const { body } = sent();
    expect(Object.keys(body).sort()).toEqual([
      "input",
      "instructions",
      "max_output_tokens",
      "model",
      "store",
      "text",
    ]);
    expect(body).toMatchObject({
      model: PROVIDERS.openai.model,
      // Without this OpenAI keeps every answer for at least 30 days.
      store: false,
      instructions: REFLECT_POLICY,
      max_output_tokens: APP_MAX_OUTPUT_TOKENS,
      text: {
        format: {
          type: "json_schema",
          name: "reflection",
          strict: true,
          schema: REFLECTION_SCHEMA,
        },
      },
    });
    const material = JSON.parse(String(body["input"])) as {
      entries: { name: string }[];
      question: string;
    };
    expect(material.entries.map((entry) => entry.name)).toEqual(["E1", "E2"]);
    expect(material.question).toBe(REFLECT.question);
  });

  it("says so when only part of the journal was sent (AC-09)", async () => {
    network.mockResolvedValue(Response.json(reflectOk));

    await provider().reflect({ ...REFLECT_PROMPT, partial: true }, live());

    expect(sent().body["instructions"]).toBe(
      `${REFLECT_POLICY}\n\n${PARTIAL_NOTE}`,
    );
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
        instructions: policy,
        text: { format: { name, schema, strict: true } },
      });
    },
  );

  it("asks for the key once for each request and keeps none", async () => {
    const readKey = vi.fn(() => Promise.resolve<string | undefined>(KEY));
    const openai = new OpenAiProvider(readKey);
    network.mockImplementation(() => Promise.resolve(Response.json(reflectOk)));

    await openai.reflect(REFLECT_PROMPT, live());
    await openai.reflect(REFLECT_PROMPT, live());

    expect(readKey).toHaveBeenCalledTimes(2);
  });

  it("sends nothing without a key", async () => {
    const openai = new OpenAiProvider(() => Promise.resolve(undefined));

    expect(await openai.validateConfig()).toEqual({
      ok: false,
      reason: "no_credential",
    });
    await expect(openai.reflect(REFLECT_PROMPT, live())).rejects.toMatchObject({
      kind: "no_credential",
    });
    expect(network).not.toHaveBeenCalled();
  });
});

describe("what the OpenAI adapter returns (AI-007; ADR-0008)", () => {
  it.each([
    ["a Reflect answer", reflectOk, parseReflection],
    ["cards", cardsOk, parseCards],
    ["other wordings", alternativesOk, parseAlternatives],
  ] as const)(
    "takes %s out of the response, unchecked",
    (_name, body, parse) => {
      const answer = answerIn(body);

      expect(() => parse(answer)).not.toThrow();
    },
  );
});

describe("how the OpenAI adapter fails (AI-014, AI-017; AC-15)", () => {
  it.each([
    [401, "invalid_credential"],
    [403, "invalid_credential"],
    [408, "timeout"],
    [429, "rate_limited"],
    [400, "provider_error"],
    [404, "provider_error"],
    [500, "provider_error"],
    [503, "provider_error"],
  ] as const)("a %i is named %s", async (status, kind) => {
    expect(failureFor(status)).toBe(kind);
    network.mockResolvedValue(Response.json(error401, { status }));

    const error = await failure();

    expect(error).toBeInstanceOf(AiError);
    expect(classifyAiError(error)).toBe(kind);
    // One attempt: the adapter never tries again.
    expect(network).toHaveBeenCalledOnce();
  });

  it("never carries OpenAI's own error text or the key in a failure", async () => {
    network.mockResolvedValue(Response.json(error401, { status: 401 }));

    const error = await failure();

    const shown = `${String(error)} ${JSON.stringify(error)}`;
    expect(shown).not.toContain(PROVIDER_TEXT);
    expect(shown).not.toContain("Incorrect");
    expect(shown).not.toContain(KEY);
  });

  it.each([
    ["a refusal", refusal, "response.refusal"],
    ["an answer that was cut off", incomplete, "response.status"],
    ["text that is not JSON", notJson, "answer"],
    ["two texts", twoTexts, "response.output.text"],
    ["no message at all", noMessage, "response.output.text"],
    ["no output list", { status: "completed" }, "response.output"],
    [
      "a message with no content list",
      { status: "completed", output: [{ type: "message" }] },
      "response.output.content",
    ],
    [
      "a text part with no text",
      {
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text" }] }],
      },
      "response.output.text",
    ],
    ["a body that is not an object", ["completed"], "response"],
  ] as const)("%s is no answer at all", async (_name, body, path) => {
    network.mockResolvedValue(Response.json(body));

    const error = await failure();

    expect(error).toBeInstanceOf(MalformedResponseError);
    expect(error).toMatchObject({ path });
    expect(classifyAiError(error)).toBe("invalid_output");
    expect(String(error)).not.toContain(PROVIDER_TEXT);
    expect(network).toHaveBeenCalledOnce();
  });

  it("a response OpenAI says failed is the provider's problem", async () => {
    network.mockResolvedValue(Response.json(failed));

    expect(classifyAiError(await failure())).toBe("provider_error");
  });

  it("a 200 that is not JSON is an answer that cannot be used", async () => {
    network.mockResolvedValue(new Response("<html>"));

    expect(classifyAiError(await failure())).toBe("invalid_output");
  });

  it("not reaching OpenAI is a network failure, tried once", async () => {
    network.mockRejectedValue(new TypeError("Failed to fetch"));

    expect(classifyAiError(await failure())).toBe("network");
    expect(network).toHaveBeenCalledOnce();
  });

  it.each([
    ["AbortError", "cancelled"],
    ["TimeoutError", "timeout"],
  ] as const)(
    "a request stopped with %s is passed on as it is, not as an error of its own",
    async (name, kind) => {
      const stop = new DOMException("The request was stopped", name);
      network.mockRejectedValue(stop);

      const error = await failure();

      expect(error).toBe(stop);
      expect(classifyAiError(error)).toBe(kind);
    },
  );

  it("a request stopped while the answer was arriving is passed on too", async () => {
    const stop = new DOMException("The request was stopped", "AbortError");
    const response = Response.json(reflectOk);
    vi.spyOn(response, "json").mockRejectedValue(stop);
    network.mockResolvedValue(response);

    expect(await failure()).toBe(stop);
  });

  it("lets go of a refused response even if it is already closed", async () => {
    const response = new Response("x", { status: 500 });
    const body = response.body;
    if (body === null) {
      throw new Error("The response has no body");
    }
    vi.spyOn(body, "cancel").mockRejectedValue(new TypeError("locked"));

    await expect(discard(response)).resolves.toBeUndefined();
    await expect(discard(new Response(null, { status: 204 }))).resolves.toBe(
      undefined,
    );
  });
});

/** Every object in a schema, however deep. */
function objects(
  schema: JsonSchema,
): Extract<JsonSchema, { type: "object" }>[] {
  if (schema.type === "array") {
    return objects(schema.items);
  }
  if (schema.type === "object") {
    return [schema, ...Object.values(schema.properties).flatMap(objects)];
  }
  return [];
}

describe("the form a provider is held to (AI-007, AI-008)", () => {
  it.each(Object.entries(ANSWER_FORMS))(
    "%s: every object allows only its own fields and requires them all",
    (_kind, form) => {
      const found = objects(form.schema);

      expect(form.schema.type).toBe("object");
      expect(form.name).toMatch(/^[a-z_-]{1,64}$/);
      expect(found.length).toBeGreaterThan(0);
      for (const each of found) {
        expect(each.additionalProperties).toBe(false);
        expect([...each.required].sort()).toEqual(
          Object.keys(each.properties).sort(),
        );
      }
    },
  );

  it("offers the same choices the app's own check accepts", () => {
    const text = JSON.stringify(CARDS_SCHEMA);

    expect(text).toContain(JSON.stringify(CARD_TYPES));
    expect(text).toContain(JSON.stringify(SEGMENT_CATEGORIES));
    expect(text).toContain(JSON.stringify(EVIDENCE_KINDS));
    expect(JSON.stringify(REFLECTION_SCHEMA)).toContain(
      JSON.stringify([
        "good",
        "improve",
        "loved",
        "went_well",
        "difficult",
        "remember",
      ]),
    );
  });
});

describe("sizing a request on the device (AI-018, D-18)", () => {
  it("counts three bytes to a token, rounding up, in any script", () => {
    expect(tokensIn("")).toBe(0);
    expect(tokensIn("abcd")).toBe(2);
    // Three bytes each in UTF-8.
    expect(tokensIn("日本語")).toBe(3);
  });

  it("counts what the person wrote, and leaves the instructions to the reserve", () => {
    const openai = provider();
    const longer = { ...REFLECT_PROMPT, question: "why ".repeat(300) };

    expect(openai.estimateTokens(longer)).toBeGreaterThan(
      openai.estimateTokens(REFLECT_PROMPT) + 300,
    );
    expect(openai.estimateTokens({ ...REFLECT_PROMPT, partial: true })).toBe(
      openai.estimateTokens(REFLECT_PROMPT),
    );
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    ["Reflect", `${REFLECT_POLICY}\n\n${PARTIAL_NOTE}`],
    ["cards", CARDS_POLICY],
    ["other wordings", ALTERNATIVES_POLICY],
  ])(
    "the instructions for %s fit the tokens set aside for them",
    (_n, text) => {
      expect(tokensIn(text)).toBeLessThanOrEqual(POLICY_RESERVE_TOKENS);
    },
  );

  it("reports the model's limits as ADR-0007 records them", () => {
    expect(provider().capabilities()).toEqual({
      structuredOutput: true,
      cancellation: true,
      maxInputTokens: 922_000,
      maxOutputTokens: 128_000,
    });
  });
});
