import { FakeProvider } from "../../../src/ai/fake-provider";
import { AnthropicProvider } from "../../../src/ai/providers/anthropic";
import { OpenAiProvider } from "../../../src/ai/providers/openai";
import { conformance } from "./conformance";
import anthropicAlternatives from "./fixtures/anthropic/alternatives.ok.json";
import anthropicCards from "./fixtures/anthropic/cards.ok.json";
import anthropicReflect from "./fixtures/anthropic/reflect.ok.json";
import alternativesOk from "./fixtures/openai/alternatives.ok.json";
import cardsOk from "./fixtures/openai/cards.ok.json";
import reflectOk from "./fixtures/openai/reflect.ok.json";

// A made-up key. Built from parts so that nothing key-shaped is written
// down, even a false one.
const KEY = ["sk", "CANARY", "conformance"].join("-");

conformance("the stand-in", {
  make: () => new FakeProvider(),
  respond: () => undefined,
});

const OPENAI = {
  reflect: reflectOk,
  cards: cardsOk,
  "segment-alternatives": alternativesOk,
};

conformance("OpenAI", {
  make: () => new OpenAiProvider(() => Promise.resolve(KEY)),
  respond: (kind) => Response.json(OPENAI[kind]),
});

const ANTHROPIC = {
  reflect: anthropicReflect,
  cards: anthropicCards,
  "segment-alternatives": anthropicAlternatives,
};

conformance("Anthropic", {
  make: () => new AnthropicProvider(() => Promise.resolve(KEY)),
  respond: (kind) => Response.json(ANTHROPIC[kind]),
});
