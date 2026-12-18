import { afterEach, describe, expect, it, vi } from "vitest";

import { consumeConsent, grantConsent } from "../../../src/ai/consent";
import {
  FAKE_PROVIDER_MARK,
  FakeProvider,
} from "../../../src/ai/fake-provider";
import {
  AiGateway,
  ConsentRequiredError,
  LARGE_REQUEST_TOKENS,
  NoProviderError,
  RequestTooLargeError,
  createGateway,
} from "../../../src/ai/gateway";
import { PROVIDERS } from "../../../src/ai/config";
import { MalformedResponseError } from "../../../src/ai/contracts";
import { ProviderCredentials } from "../../../src/ai/credentials";
import { UngroundedCitationError } from "../../../src/ai/grounding";
import {
  DuplicateSourceError,
  buildManifest,
  promptFor,
} from "../../../src/ai/manifest";
import type {
  AIProvider,
  AiPrompt,
  AiRequest,
  CardsPrompt,
  CardsRequest,
  ReflectPrompt,
  ReflectRequest,
  SegmentAlternativesPrompt,
  SegmentAlternativesRequest,
  SourceEntry,
} from "../../../src/ai/provider";

import { newCredential } from "../../../src/domain/settings/credential";
import { MemoryRecordStore } from "../../../src/storage/record-store";
import { REFLECT } from "./conformance";
import reflectOk from "./fixtures/openai/reflect.ok.json";

afterEach(() => {
  vi.unstubAllEnvs();
});

// Made-up keys, built from parts so nothing key-shaped is written down.
const KEY = ["sk", "CANARY", "gateway", "0123456789"].join("-");
const OTHER_KEY = ["sk", "ant", "CANARY", "gateway", "9876543210"].join("-");

const ENTRY: SourceEntry = {
  id: "00000000-0000-4000-8000-0000000000e1",
  contentHash: "a".repeat(64),
  responses: {
    good: "CANARY good",
    improve: "CANARY improve",
    loved: "CANARY loved",
  },
};

function reflect(question = "Synthetic question"): ReflectRequest {
  return { kind: "reflect", question, entries: [ENTRY] };
}

const CARDS: CardsRequest = {
  kind: "cards",
  topic: "Synthetic topic",
  entries: [ENTRY],
};
const SEGMENT: SegmentAlternativesRequest = {
  kind: "segment-alternatives",
  text: "Synthetic wording",
  entries: [ENTRY],
};

/** What a provider is given for a request: names and text only. */
function sent(request: ReflectRequest): ReflectPrompt;
function sent(request: CardsRequest): CardsPrompt;
function sent(request: SegmentAlternativesRequest): SegmentAlternativesPrompt;
function sent(request: AiRequest): AiPrompt {
  return promptFor(request, buildManifest(request.entries));
}

/** That many different entries with the same text. */
function many(count: number): SourceEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    ...ENTRY,
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  }));
}

function connected(): { gateway: AiGateway; provider: FakeProvider } {
  const provider = new FakeProvider();
  return { gateway: new AiGateway(provider), provider };
}

describe("no consent, no call (SEC-009, invariant 2)", () => {
  it("refuses to call a provider without a fresh consent token", async () => {
    const { gateway, provider } = connected();
    const request = reflect();

    await expect(gateway.reflect(request, undefined as never)).rejects.toThrow(
      ConsentRequiredError,
    );
    const token = grantConsent(request);
    await gateway.reflect(request, token);
    await expect(gateway.reflect(request, token)).rejects.toThrow(
      ConsentRequiredError,
    );

    // The provider was reached exactly once.
    expect(provider.calls).toEqual([sent(request)]);
  });

  it("a token for one request cannot authorise another, even one that looks the same", async () => {
    const { gateway, provider } = connected();
    const [shown, other, twin] = [reflect("A"), reflect("B"), reflect("A")];

    await expect(gateway.reflect(other, grantConsent(shown))).rejects.toThrow(
      ConsentRequiredError,
    );
    await expect(gateway.reflect(twin, grantConsent(shown))).rejects.toThrow(
      ConsentRequiredError,
    );

    expect(provider.calls).toEqual([]);
  });

  it("a token is used up by the attempt it was refused for", async () => {
    const { gateway, provider } = connected();
    const [shown, other] = [reflect("A"), reflect("B")];
    const token = grantConsent(shown);
    await expect(gateway.reflect(other, token)).rejects.toThrow(
      ConsentRequiredError,
    );

    // Offering it again, now with the right request, does not work either.
    await expect(gateway.reflect(shown, token)).rejects.toThrow(
      ConsentRequiredError,
    );
    expect(provider.calls).toEqual([]);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["true", true],
    ["a word", "yes"],
    ["an empty object", {}],
    ["a frozen empty object", Object.freeze({})],
    ["a copy of a real token", { ...grantConsent(reflect()) }],
  ])("does not accept %s as consent", async (_name, forged) => {
    const { gateway, provider } = connected();

    await expect(gateway.reflect(reflect(), forged as never)).rejects.toThrow(
      ConsentRequiredError,
    );
    expect(provider.calls).toEqual([]);
  });

  it("asks for consent on every kind of call", async () => {
    const { gateway, provider } = connected();

    await expect(
      gateway.generateCards(CARDS, undefined as never),
    ).rejects.toThrow(ConsentRequiredError);
    await expect(
      gateway.generateSegmentAlternatives(SEGMENT, undefined as never),
    ).rejects.toThrow(ConsentRequiredError);
    expect(provider.calls).toEqual([]);

    await gateway.generateCards(CARDS, grantConsent(CARDS));
    await gateway.generateSegmentAlternatives(SEGMENT, grantConsent(SEGMENT));
    expect(provider.calls).toEqual([sent(CARDS), sent(SEGMENT)]);
  });

  it("a token for one kind of call does not work for another", async () => {
    const { gateway, provider } = connected();

    await expect(
      gateway.generateCards(CARDS, grantConsent(reflect())),
    ).rejects.toThrow(ConsentRequiredError);
    expect(provider.calls).toEqual([]);
  });

  it("the token registry gives nothing away: consuming twice fails the second time", () => {
    const request = reflect();
    const token = grantConsent(request);

    expect(consumeConsent(token, request)).toBe(true);
    expect(consumeConsent(token, request)).toBe(false);
  });
});

describe("one attempt, no retry, no other provider (AI-014, invariant 2)", () => {
  function failing(): AIProvider & { attempts: number } {
    const base = new FakeProvider();
    const made = {
      id: base.id,
      name: base.name,
      attempts: 0,
      capabilities: () => base.capabilities(),
      validateConfig: () => base.validateConfig(),
      estimateTokens: (prompt: AiPrompt) => base.estimateTokens(prompt),
      reflect: () => {
        made.attempts += 1;
        return Promise.reject(new Error("synthetic provider failure"));
      },
      generateCards: () => Promise.reject(new Error("unused")),
      generateSegmentAlternatives: () => Promise.reject(new Error("unused")),
    };
    return made as AIProvider & { attempts: number };
  }

  it("a failed call is not tried again, and asking again needs new consent", async () => {
    const provider = failing();
    const gateway = new AiGateway(provider);
    const request = reflect();
    const token = grantConsent(request);

    await expect(gateway.reflect(request, token)).rejects.toThrow(
      "synthetic provider failure",
    );
    expect(provider.attempts).toBe(1);

    await expect(gateway.reflect(request, token)).rejects.toThrow(
      ConsentRequiredError,
    );
    expect(provider.attempts).toBe(1);
  });

  it("returns only a checked answer, tied to the entries that were sent (AI-012)", async () => {
    const { gateway } = connected();
    const request = reflect();

    const answer = await gateway.reflect(request, grantConsent(request));

    expect(answer).toEqual({
      markdown: "A test answer about 1 entries. [c1]",
      citations: [
        {
          claimId: "c1",
          evidence: [
            {
              entryId: ENTRY.id,
              responseKey: "good",
              start: 0,
              end: ENTRY.responses.good.length,
              sourceHash: ENTRY.contentHash,
            },
          ],
        },
      ],
      sources: [{ entryId: ENTRY.id, sourceHash: ENTRY.contentHash }],
      coverage: {
        includedEntryIds: [ENTRY.id],
        omittedEntryCount: 0,
        truncated: false,
      },
    });
  });

  it("reports what the request said it left out", async () => {
    const { gateway } = connected();
    const request: ReflectRequest = {
      ...reflect(),
      coverage: { omittedEntryCount: 7, truncated: true },
    };

    const answer = await gateway.reflect(request, grantConsent(request));

    expect(answer.coverage).toEqual({
      includedEntryIds: [ENTRY.id],
      omittedEntryCount: 7,
      truncated: true,
    });
  });

  it("returns checked cards and checked wordings", async () => {
    const { gateway } = connected();

    const cards = await gateway.generateCards(CARDS, grantConsent(CARDS));
    const wordings = await gateway.generateSegmentAlternatives(
      SEGMENT,
      grantConsent(SEGMENT),
    );

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      type: "appreciation",
      sourceEntryIds: [ENTRY.id],
    });
    expect(cards[0]?.segments[0]?.evidence).toEqual([
      {
        entryId: ENTRY.id,
        responseKey: "good",
        start: 0,
        end: ENTRY.responses.good.length,
        sourceHash: ENTRY.contentHash,
      },
    ]);
    expect(wordings).toEqual({
      alternatives: ["A test alternative.", "Another test alternative."],
    });
  });

  /** A provider that returns whatever it is told to, and counts the calls. */
  function answering(raw: unknown): AIProvider & { attempts: number } {
    const base = new FakeProvider();
    const answer = () => {
      made.attempts += 1;
      return Promise.resolve(raw);
    };
    const made = {
      id: base.id,
      name: base.name,
      attempts: 0,
      capabilities: () => base.capabilities(),
      validateConfig: () => base.validateConfig(),
      estimateTokens: (prompt: AiPrompt) => base.estimateTokens(prompt),
      reflect: answer,
      generateCards: answer,
      generateSegmentAlternatives: answer,
    };
    return made;
  }

  it.each([
    [
      "cites an entry that was not sent",
      {
        markdown: "[c1]",
        citations: [
          {
            claimId: "c1",
            evidence: [{ alias: "E2", key: "good", quote: "CANARY good" }],
          },
        ],
      },
      UngroundedCitationError,
    ],
    [
      "quotes words that are not in the entry",
      {
        markdown: "[c1]",
        citations: [
          {
            claimId: "c1",
            evidence: [{ alias: "E1", key: "good", quote: "never written" }],
          },
        ],
      },
      UngroundedCitationError,
    ],
    [
      "is in the form the stand-in used before the contract",
      { answer: "Text", sources: [{ entryId: ENTRY.id }] },
      MalformedResponseError,
    ],
  ])(
    "refuses an answer that %s, whole, and does not ask again (AC-07)",
    async (_name, raw, expected) => {
      const provider = answering(raw);
      const gateway = new AiGateway(provider);
      const request = reflect();
      const token = grantConsent(request);

      await expect(gateway.reflect(request, token)).rejects.toThrow(expected);
      expect(provider.attempts).toBe(1);

      // The refusal used the consent up, like any other attempt.
      await expect(gateway.reflect(request, token)).rejects.toThrow(
        ConsentRequiredError,
      );
      expect(provider.attempts).toBe(1);
    },
  );

  it("checks cards and wordings the same way", async () => {
    const gateway = new AiGateway(answering({ cards: [], alternatives: [] }));

    await expect(
      gateway.generateCards(CARDS, grantConsent(CARDS)),
    ).rejects.toThrow(MalformedResponseError);
    await expect(
      gateway.generateSegmentAlternatives(SEGMENT, grantConsent(SEGMENT)),
    ).rejects.toThrow(MalformedResponseError);
  });

  it("never gives a provider an entry's ID or content hash (D-16)", async () => {
    const { gateway, provider } = connected();
    const request = reflect();

    await gateway.reflect(request, grantConsent(request));
    await gateway.generateCards(CARDS, grantConsent(CARDS));
    await gateway.generateSegmentAlternatives(SEGMENT, grantConsent(SEGMENT));

    const given = JSON.stringify(provider.calls);
    expect(provider.calls).toHaveLength(3);
    expect(given).toContain("CANARY good");
    expect(given).not.toContain(ENTRY.id);
    expect(given).not.toContain(ENTRY.contentHash);
  });

  it("refuses a request that lists an entry twice, before sending anything", async () => {
    const { gateway, provider } = connected();
    const twice: ReflectRequest = {
      kind: "reflect",
      question: "Synthetic",
      entries: [ENTRY, ENTRY],
    };

    await expect(gateway.reflect(twice, grantConsent(twice))).rejects.toThrow(
      DuplicateSourceError,
    );
    expect(provider.calls).toEqual([]);
  });

  it("passes a cancellation on to the provider", async () => {
    const { gateway, provider } = connected();
    const request = reflect();
    const cancel = new AbortController();
    cancel.abort();

    await expect(
      gateway.reflect(request, grantConsent(request), cancel.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(provider.calls).toEqual([]);
  });

  it("a token spent on a request that was too large cannot be used again", async () => {
    const { gateway, provider } = connected();
    const huge: ReflectRequest = {
      kind: "reflect",
      question: "Synthetic",
      entries: many(400),
    };
    const token = grantConsent(huge);

    await expect(gateway.reflect(huge, token)).rejects.toThrow(
      RequestTooLargeError,
    );
    await expect(gateway.reflect(huge, token)).rejects.toThrow(
      ConsentRequiredError,
    );
    expect(provider.calls).toEqual([]);
  });

  it("refuses a request larger than the provider accepts, before sending anything", async () => {
    const { gateway, provider } = connected();
    const huge: ReflectRequest = {
      kind: "reflect",
      question: "Synthetic",
      entries: many(400),
    };

    await expect(gateway.reflect(huge, grantConsent(huge))).rejects.toThrow(
      RequestTooLargeError,
    );
    expect(provider.calls).toEqual([]);
  });
});

describe("with no provider connected (AI-001)", () => {
  it("says so, checks as not configured, and can send nothing", async () => {
    const gateway = new AiGateway(undefined);
    const request = reflect();

    expect(gateway.state()).toEqual({ kind: "none" });
    expect(await gateway.validateConfig()).toEqual({
      ok: false,
      reason: "no_credential",
    });
    expect(() => gateway.disclose(request)).toThrow(NoProviderError);
    await expect(
      gateway.reflect(request, grantConsent(request)),
    ).rejects.toThrow(NoProviderError);
  });

  it("a provider is used as the provider, whatever other fields it carries", () => {
    const provider = Object.assign(new FakeProvider(), { current: "extra" });

    expect(new AiGateway(provider).state()).toEqual({
      kind: "connected",
      name: "Test provider",
      standIn: true,
    });
  });

  it("builds other than production use the stand-in, whatever key is saved", async () => {
    const credentials = new ProviderCredentials(new MemoryRecordStore());
    const gateway = createGateway(credentials);
    await credentials.save("openai", KEY);
    await vi.waitFor(() => {
      expect(credentials.chosen()).toBe("openai");
    });

    expect(gateway.state()).toEqual({
      kind: "connected",
      name: "Test provider",
      standIn: true,
    });
  });
});

describe("the saved key chooses the real provider (ADR-0007, ADR-0023, AI-001)", () => {
  const network = vi.fn<typeof fetch>();

  function production(): {
    records: MemoryRecordStore;
    credentials: ProviderCredentials;
    gateway: AiGateway;
  } {
    vi.stubEnv("MODE", "production");
    vi.stubGlobal("fetch", network);
    network.mockReset();
    const records = new MemoryRecordStore();
    const credentials = new ProviderCredentials(records);
    return { records, credentials, gateway: createGateway(credentials) };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("a production build has no provider until a key is saved, and saving one calls nobody", async () => {
    const { credentials, gateway } = production();
    const changed = vi.fn();
    gateway.subscribe(changed);

    expect(gateway.state()).toEqual({ kind: "none" });

    await credentials.save("openai", KEY);
    await vi.waitFor(() => {
      expect(gateway.state()).toEqual({
        kind: "connected",
        name: "OpenAI",
        standIn: false,
      });
    });
    expect(changed).toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });

  it("replacing the key with the other provider's changes the provider", async () => {
    const { credentials, gateway } = production();
    await credentials.save("openai", KEY);
    await credentials.save("anthropic", OTHER_KEY);

    await vi.waitFor(() => {
      expect(gateway.state()).toMatchObject({ name: "Anthropic" });
    });
  });

  it("deleting the key, or locking, leaves no provider", async () => {
    const { records, credentials, gateway } = production();
    const label = await credentials.save("openai", KEY);
    await vi.waitFor(() => {
      expect(gateway.state().kind).toBe("connected");
    });

    await credentials.remove(label.id);
    await vi.waitFor(() => {
      expect(gateway.state()).toEqual({ kind: "none" });
    });

    await credentials.save("anthropic", OTHER_KEY);
    await vi.waitFor(() => {
      expect(gateway.state().kind).toBe("connected");
    });
    records.lock();
    await vi.waitFor(() => {
      expect(gateway.state()).toEqual({ kind: "none" });
    });
  });

  it("two saved keys connect no provider: the app never picks between them", async () => {
    const { records, credentials, gateway } = production();
    await records.put(
      "provider-credential",
      newCredential("openai", KEY, new Date(0)),
    );
    await records.put(
      "provider-credential",
      newCredential("anthropic", OTHER_KEY, new Date(0)),
    );

    await vi.waitFor(() => {
      expect(credentials.chosen()).toBeUndefined();
    });
    expect(gateway.state()).toEqual({ kind: "none" });
    expect(await credentials.keyFor("openai")).toBeUndefined();
    expect(await credentials.keyFor("anthropic")).toBeUndefined();
  });

  it("a key is given only to the provider it belongs to", async () => {
    const { credentials } = production();
    await credentials.save("openai", KEY);

    expect(await credentials.keyFor("openai")).toBe(KEY);
    expect(await credentials.keyFor("anthropic")).toBeUndefined();
  });

  it("an agreed request goes once, to the saved key's provider, with that key and nowhere else", async () => {
    const { credentials, gateway } = production();
    await credentials.save("openai", KEY);
    await vi.waitFor(() => {
      expect(gateway.state().kind).toBe("connected");
    });
    network.mockResolvedValue(Response.json(reflectOk));

    expect(gateway.disclose(REFLECT).provider).toBe("OpenAI");
    expect(network).not.toHaveBeenCalled();
    const answer = await gateway.reflect(REFLECT, grantConsent(REFLECT));

    expect(answer.citations.length).toBeGreaterThan(0);
    expect(network).toHaveBeenCalledTimes(1);
    const [url, init] = network.mock.calls[0] ?? [];
    expect(url).toBe(PROVIDERS.openai.endpoint);
    expect(new Headers(init?.headers).get("authorization")).toBe(
      `Bearer ${KEY}`,
    );
  });

  it("a request agreed for one provider is never sent to another", async () => {
    const { credentials, gateway } = production();
    await credentials.save("openai", KEY);
    await vi.waitFor(() => {
      expect(gateway.state().kind).toBe("connected");
    });
    const request = { ...REFLECT };
    gateway.disclose(request);
    const consent = grantConsent(request);

    // The key is replaced, as another device could do, before sending.
    await credentials.save("anthropic", OTHER_KEY);
    await vi.waitFor(() => {
      expect(gateway.state()).toMatchObject({ name: "Anthropic" });
    });

    await expect(gateway.reflect(request, consent)).rejects.toThrow(
      ConsentRequiredError,
    );
    expect(network).not.toHaveBeenCalled();
  });

  it("a key deleted after agreeing means nothing is sent", async () => {
    const { records, credentials, gateway } = production();
    const label = await credentials.save("openai", KEY);
    await vi.waitFor(() => {
      expect(gateway.state().kind).toBe("connected");
    });
    const request = { ...REFLECT };
    gateway.disclose(request);
    const consent = grantConsent(request);
    // Deleted in the store, and the request sent before the choice has
    // been read again: the adapter asks for the key and finds none.
    const sent = (async () => {
      await records.delete("provider-credential", label.id);
      return gateway.reflect(request, consent);
    })();

    await expect(sent).rejects.toThrow();
    expect(network).not.toHaveBeenCalled();
  });
});

describe("what the person is shown before agreeing (AI-015, AI-016)", () => {
  it("names the provider, counts the entries and says what else is sent", () => {
    const { gateway } = connected();

    expect(gateway.disclose(reflect())).toMatchObject({
      provider: "Test provider",
      entries: 1,
      also: "your question",
      large: false,
    });
    expect(gateway.disclose(CARDS).also).toBe("your topic");
    expect(gateway.disclose(SEGMENT).also).toBe("the wording you chose");
  });

  it("carries no journal text: only names, counts and sizes", () => {
    const { gateway } = connected();

    expect(
      JSON.stringify(gateway.disclose(reflect("CANARY question"))),
    ).not.toContain("CANARY");
  });

  it("points out a large request", () => {
    const { gateway } = connected();
    const large: ReflectRequest = {
      kind: "reflect",
      question: "Synthetic",
      entries: many(160),
    };

    const disclosure = gateway.disclose(large);

    expect(disclosure.estimatedTokens).toBeGreaterThanOrEqual(
      LARGE_REQUEST_TOKENS,
    );
    expect(disclosure.large).toBe(true);
  });

  it("describing a request seals it, so what is described is what is sent (SEC-009)", () => {
    const { gateway } = connected();
    const request = {
      kind: "reflect" as const,
      question: "Synthetic question",
      entries: [{ ...ENTRY, responses: { ...ENTRY.responses } }],
    };

    gateway.disclose(request);

    expect(() => {
      request.question = "Another question";
    }).toThrow(TypeError);
    expect(() => {
      request.entries.push(ENTRY);
    }).toThrow(TypeError);
    expect(() => {
      (request.entries[0] as SourceEntry as { id: string }).id = "other";
    }).toThrow(TypeError);
    expect(() => {
      (request.entries[0]?.responses as { good: string }).good = "Changed";
    }).toThrow(TypeError);
  });

  it("seals what a request holds even if the request itself was already frozen", () => {
    const { gateway } = connected();
    const entry = { ...ENTRY, responses: { ...ENTRY.responses } };
    const entries = [entry];
    const request = Object.freeze({
      kind: "reflect" as const,
      question: "Synthetic question",
      entries,
    });

    gateway.disclose(request);

    expect(() => {
      entries.push(ENTRY);
    }).toThrow(TypeError);
    expect(() => {
      entry.responses.good = "Changed";
    }).toThrow(TypeError);
  });

  it("seals a request that refers to itself without looping", () => {
    const request: ReflectRequest & { self?: unknown } = {
      kind: "reflect",
      question: "Synthetic question",
      entries: [],
    };
    request.self = request;

    expect(Object.isFrozen(grantConsent(request))).toBe(true);
    expect(Object.isFrozen(request.entries)).toBe(true);
  });

  it("a request cannot be changed between agreeing and sending", async () => {
    const { gateway, provider } = connected();
    const request = {
      kind: "reflect" as const,
      question: "Synthetic question",
      entries: [{ ...ENTRY, responses: { ...ENTRY.responses } }],
    };
    const before = structuredClone(request);
    const token = grantConsent(request);

    expect(() => {
      request.question = "Send everything instead";
    }).toThrow(TypeError);
    expect(() => {
      request.entries.push({ ...ENTRY, id: "smuggled" });
    }).toThrow(TypeError);
    await gateway.reflect(request, token);

    expect(provider.calls).toEqual([sent(before)]);
  });

  it("describing a request sends nothing and uses no consent", () => {
    const { gateway, provider } = connected();
    const request = reflect();
    const token = grantConsent(request);

    gateway.disclose(request);
    gateway.disclose(request);

    expect(provider.calls).toEqual([]);
    expect(consumeConsent(token, request)).toBe(true);
  });
});

describe("the stand-in provider (AI-001)", () => {
  it("is marked as a stand-in, so a production build can be checked for it", () => {
    expect(new FakeProvider().mark).toBe(FAKE_PROVIDER_MARK);
    expect(FAKE_PROVIDER_MARK).toMatch(/^warmly\.fake\./);
  });

  it("is ready without a key and says what it can do", async () => {
    const provider = new FakeProvider();

    expect(await provider.validateConfig()).toEqual({ ok: true });
    expect(provider.capabilities()).toEqual({
      structuredOutput: true,
      cancellation: true,
      maxInputTokens: 8_000,
      maxOutputTokens: 1_000,
    });
  });

  it("answers the same way every time, quoting only what it was sent", async () => {
    const provider = new FakeProvider();
    const signal = new AbortController().signal;
    const quote = { alias: "E1", key: "good", quote: "CANARY good" };

    const first = await provider.generateCards(sent(CARDS), signal);
    const second = await provider.generateCards(sent(CARDS), signal);
    const alternatives = await provider.generateSegmentAlternatives(
      sent(SEGMENT),
      signal,
    );

    expect(second).toEqual(first);
    expect(first).toEqual({
      cards: [
        {
          type: "appreciation",
          theme: "A test theme",
          segments: [
            {
              category: "appreciation",
              text: "A test card.",
              evidenceKind: "paraphrase",
              teachingExplanation: "A test explanation.",
              evidence: [quote],
            },
          ],
        },
      ],
    });
    expect(await provider.reflect(sent(reflect()), signal)).toEqual({
      markdown: "A test answer about 1 entries. [c1]",
      citations: [{ claimId: "c1", evidence: [quote] }],
    });
    expect(alternatives).toEqual({
      alternatives: ["A test alternative.", "Another test alternative."],
    });
  });

  it("quotes the first answer that has any text, at most forty characters and three entries", async () => {
    const provider = new FakeProvider();
    const signal = new AbortController().signal;
    const long =
      "A synthetic sentence that runs on well past forty characters.";
    const entries = [
      { ...ENTRY, responses: { good: "  ", improve: ` ${long}`, loved: "x" } },
      { ...ENTRY, responses: { good: "", improve: "", loved: "" } },
      ...many(4),
    ].map((entry, index) => ({ ...entry, id: `entry-${String(index)}` }));
    const request: ReflectRequest = {
      kind: "reflect",
      question: "Synthetic",
      entries,
    };

    const raw = (await provider.reflect(sent(request), signal)) as {
      citations: { evidence: unknown[] }[];
    };

    expect(raw.citations.map((citation) => citation.evidence[0])).toEqual([
      { alias: "E1", key: "improve", quote: long.slice(0, 40).trim() },
      { alias: "E3", key: "good", quote: "CANARY good" },
      { alias: "E4", key: "good", quote: "CANARY good" },
    ]);
    // And the gateway accepts it: the stand-in follows the contract.
    const answer = await new AiGateway(provider).reflect(
      request,
      grantConsent(request),
    );
    expect(answer.citations).toHaveLength(3);
  });

  it("with nothing to quote, says so and cites nothing", async () => {
    const provider = new FakeProvider();
    const empty: ReflectRequest = {
      kind: "reflect",
      question: "",
      entries: [],
    };

    expect(
      await provider.reflect(sent(empty), new AbortController().signal),
    ).toEqual({ markdown: "A test answer about 0 entries.", citations: [] });
  });

  it("is told when the entries are only part of the journal, and not otherwise (AC-09)", async () => {
    const provider = new FakeProvider();
    const part: ReflectRequest = {
      ...reflect(),
      coverage: { omittedEntryCount: 3, truncated: true },
    };

    expect(sent(part).partial).toBe(true);
    expect(sent(reflect()).partial).toBe(false);
    expect(
      sent({
        ...reflect(),
        coverage: { omittedEntryCount: 0, truncated: false },
      }).partial,
    ).toBe(false);
    const answer = (await provider.reflect(
      sent(part),
      new AbortController().signal,
    )) as { markdown: string };
    expect(answer.markdown).toContain("which are part of the journal");
  });

  it("carries what was left out through to the checked answer", async () => {
    const { gateway } = connected();
    const part: ReflectRequest = {
      ...reflect(),
      coverage: { omittedEntryCount: 3, truncated: true },
    };

    const answer = await gateway.reflect(part, grantConsent(part));

    expect(answer.coverage).toEqual({
      includedEntryIds: part.entries.map((entry) => entry.id),
      omittedEntryCount: 3,
      truncated: true,
    });
  });

  it("estimates more tokens for more text, and never none", () => {
    const provider = new FakeProvider();
    const small = provider.estimateTokens({
      kind: "reflect",
      question: "",
      sources: [],
      history: [],
      partial: false,
    });
    const larger = provider.estimateTokens(sent(reflect()));

    expect(small).toBeGreaterThan(0);
    expect(larger).toBeGreaterThan(small);
  });

  it("stops every kind of call when cancelled", async () => {
    const provider = new FakeProvider();
    const cancel = new AbortController();
    cancel.abort();

    await expect(
      provider.reflect(sent(reflect()), cancel.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(
      provider.generateCards(sent(CARDS), cancel.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    await expect(
      provider.generateSegmentAlternatives(sent(SEGMENT), cancel.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(provider.calls).toEqual([]);
  });
});
