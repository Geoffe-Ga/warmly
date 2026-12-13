/**
 * What every AI provider must do, whichever it is. The stand-in and each
 * real adapter run the same checks, so screens built against the stand-in
 * meet nothing new when a real provider is connected.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { grantConsent } from "../../../src/ai/consent";
import { AiGateway } from "../../../src/ai/gateway";
import { buildManifest, promptFor } from "../../../src/ai/manifest";
import type {
  AIProvider,
  AiRequest,
  CardsRequest,
  ReflectRequest,
  SegmentAlternativesRequest,
  SourceEntry,
} from "../../../src/ai/provider";

/** The entries every conformance request sends. Synthetic. */
export const ENTRIES: readonly SourceEntry[] = [
  {
    id: "00000000-0000-4000-8000-0000000000e1",
    contentHash: "a".repeat(64),
    responses: {
      good: "We took a calm walk by the river after dinner.",
      improve: "I interrupted twice when the day had been long.",
      loved: "A note was left on my desk before work.",
    },
  },
  {
    id: "00000000-0000-4000-8000-0000000000e2",
    contentHash: "b".repeat(64),
    responses: {
      good: "We cooked together and laughed a lot.",
      improve: "I want to listen before I answer.",
      loved: "My tea was made without my asking.",
    },
  },
];

export const REFLECT: ReflectRequest = {
  kind: "reflect",
  question: "What keeps coming up?",
  entries: ENTRIES,
};
export const CARDS: CardsRequest = {
  kind: "cards",
  topic: "",
  entries: ENTRIES,
};
export const ALTERNATIVES: SegmentAlternativesRequest = {
  kind: "segment-alternatives",
  text: "I want to listen before I answer.",
  entries: ENTRIES,
};

/** One provider, as the suite needs it. */
export interface Subject {
  /** A new provider, ready to be asked. */
  readonly make: () => AIProvider;
  /**
   * What the network gives back for a good answer to this kind of
   * request, or `undefined` for a provider that must not use the network
   * at all.
   */
  readonly respond: (kind: AiRequest["kind"]) => Response | undefined;
}

type Sent = [RequestInfo | URL, RequestInit | undefined];

/** Everything sent to the network, as text, to be searched. */
function wire(calls: readonly Sent[]): string {
  return calls
    .map(([url, init]) =>
      [
        String(url),
        JSON.stringify(Object.entries(init?.headers ?? {})),
        typeof init?.body === "string" ? init.body : "",
      ].join("\n"),
    )
    .join("\n");
}

/**
 * Run the checks against one provider.
 *
 * @param name - The provider's name in test titles.
 * @param subject - How to make it and what the network answers.
 */
export function conformance(name: string, subject: Subject): void {
  describe(`${name} is an AI provider like any other (AI-001 to AI-006)`, () => {
    let kind: AiRequest["kind"] = "reflect";
    const network = vi.fn<(...sent: Sent) => Promise<Response>>();

    beforeEach(() => {
      network.mockReset();
      network.mockImplementation((_url, init) => {
        if (init?.signal?.aborted === true) {
          return Promise.reject(
            new DOMException("The request was stopped", "AbortError"),
          );
        }
        const response = subject.respond(kind);
        return response === undefined
          ? Promise.reject(new Error("This provider must not use the network"))
          : Promise.resolve(response);
      });
      vi.stubGlobal("fetch", network);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    function gateway(): AiGateway {
      return new AiGateway(subject.make());
    }

    it("says who it is and what its model accepts", () => {
      const provider = subject.make();
      const capabilities = provider.capabilities();

      expect(provider.name.trim()).not.toBe("");
      expect(Number.isInteger(capabilities.maxInputTokens)).toBe(true);
      expect(capabilities.maxInputTokens).toBeGreaterThan(0);
      expect(Number.isInteger(capabilities.maxOutputTokens)).toBe(true);
      expect(capabilities.maxOutputTokens).toBeGreaterThan(0);
      expect(capabilities.cancellation).toBe(true);
    });

    it("checks its configuration and sizes a request without the network (AI-018)", async () => {
      const provider = subject.make();
      const manifest = buildManifest(ENTRIES);

      expect(await provider.validateConfig()).toEqual({ ok: true });
      const size = provider.estimateTokens(promptFor(REFLECT, manifest));

      expect(Number.isFinite(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
      expect(provider.estimateTokens(promptFor(REFLECT, manifest))).toBe(size);
      expect(network).not.toHaveBeenCalled();
    });

    it("counts a longer request as larger", () => {
      const provider = subject.make();
      const size = (request: ReflectRequest): number =>
        provider.estimateTokens(
          promptFor(request, buildManifest(request.entries)),
        );

      const whole = size(REFLECT);

      expect(whole).toBeGreaterThan(
        size({ ...REFLECT, entries: ENTRIES.slice(0, 1) }),
      );
      expect(
        size({ ...REFLECT, question: REFLECT.question.repeat(50) }),
      ).toBeGreaterThan(whole);
    });

    it("answers a question with citations that point at what was sent (AI-007)", async () => {
      kind = "reflect";

      const answer = await gateway().reflect(REFLECT, grantConsent(REFLECT));

      const sent = ENTRIES.map((entry) => entry.id);
      expect(answer.markdown.trim()).not.toBe("");
      for (const citation of answer.citations) {
        for (const evidence of citation.evidence) {
          expect(sent).toContain(evidence.entryId);
        }
      }
      expect(network.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it("drafts one to three cards that rest on what was sent (AC-10)", async () => {
      kind = "cards";

      const cards = await gateway().generateCards(CARDS, grantConsent(CARDS));

      expect(cards.length).toBeGreaterThanOrEqual(1);
      expect(cards.length).toBeLessThanOrEqual(3);
      expect(network.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it("offers other wordings (CC-005)", async () => {
      kind = "segment-alternatives";

      const answer = await gateway().generateSegmentAlternatives(
        ALTERNATIVES,
        grantConsent(ALTERNATIVES),
      );

      expect(answer.alternatives.length).toBeGreaterThanOrEqual(1);
      expect(network.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it("is never given an entry's ID or content hash to send (D-16)", async () => {
      for (const [next, ask] of [
        [
          "reflect",
          (g: AiGateway) => g.reflect(REFLECT, grantConsent(REFLECT)),
        ],
        [
          "cards",
          (g: AiGateway) => g.generateCards(CARDS, grantConsent(CARDS)),
        ],
      ] as const) {
        kind = next;
        await ask(gateway());
      }

      const sent = wire(network.mock.calls);
      for (const entry of ENTRIES) {
        expect(sent).not.toContain(entry.id);
        expect(sent).not.toContain(entry.contentHash);
      }
    });

    it("stops at once when the request was already cancelled (AI-016)", async () => {
      const stopped = AbortSignal.abort();
      const provider = subject.make();

      await expect(
        provider.reflect(promptFor(REFLECT, buildManifest(ENTRIES)), stopped),
      ).rejects.toMatchObject({ name: "AbortError" });
    });
  });
}
