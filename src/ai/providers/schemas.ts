/**
 * The form of each answer, as a JSON Schema a provider can be held to
 * (PRD AI-007, AI-008; ADR-0007, ADR-0008).
 *
 * A provider that supports structured output is given one of these, so
 * that what comes back is at least the right fields of the right kind.
 * That is a convenience, not a check: the app trusts no provider's schema
 * and runs its own parsers (`contracts.ts`) and grounding on every answer.
 *
 * Only what both providers' strict modes accept is used: types, fixed
 * choices, every field required and no others allowed. The limits on
 * length and count are not here, because not every provider accepts them
 * in a schema; they are in the instructions, and the parsers enforce
 * them.
 */
import { CARD_TYPES, EVIDENCE_KINDS, SEGMENT_CATEGORIES } from "../contracts";
import type {
  AfterResponseKey,
  AiPrompt,
  JournalResponseKey,
} from "../provider";

/** A JSON Schema, as far as this module writes one. */
export type JsonSchema =
  | { readonly type: "string"; readonly enum?: readonly string[] }
  | { readonly type: "array"; readonly items: JsonSchema }
  | {
      readonly type: "object";
      readonly properties: Readonly<Record<string, JsonSchema>>;
      readonly required: readonly string[];
      readonly additionalProperties: false;
    };

const JOURNAL_KEYS: readonly JournalResponseKey[] = [
  "good",
  "improve",
  "loved",
];
const AFTER_KEYS: readonly AfterResponseKey[] = [
  "went_well",
  "difficult",
  "remember",
];

const STRING: JsonSchema = { type: "string" };

/** An object with exactly these fields, all of them required. */
function object(properties: Readonly<Record<string, JsonSchema>>): JsonSchema {
  return {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

function listOf(items: JsonSchema): JsonSchema {
  return { type: "array", items };
}

function choice(options: readonly string[]): JsonSchema {
  return { type: "string", enum: options };
}

/** A quote from one answer of one entry, named by the given keys. */
function evidence(keys: readonly string[]): JsonSchema {
  return object({ alias: STRING, key: choice(keys), quote: STRING });
}

/** The form of a Reflect answer (`WireReflection`). */
export const REFLECTION_SCHEMA: JsonSchema = object({
  markdown: STRING,
  citations: listOf(
    object({
      claimId: STRING,
      evidence: listOf(evidence([...JOURNAL_KEYS, ...AFTER_KEYS])),
    }),
  ),
});

/** The form of a cards answer (`WireCard` in a list). */
export const CARDS_SCHEMA: JsonSchema = object({
  cards: listOf(
    object({
      type: choice(CARD_TYPES),
      theme: STRING,
      segments: listOf(
        object({
          category: choice(SEGMENT_CATEGORIES),
          text: STRING,
          evidenceKind: choice(EVIDENCE_KINDS),
          teachingExplanation: STRING,
          // Cards are drafted from journal entries only.
          evidence: listOf(evidence(JOURNAL_KEYS)),
        }),
      ),
    }),
  ),
});

/** The form of an answer offering other wordings. */
export const ALTERNATIVES_SCHEMA: JsonSchema = object({
  alternatives: listOf(STRING),
});

/** The schema for each kind of request, with a name a provider can show. */
export const ANSWER_FORMS: Readonly<
  Record<
    AiPrompt["kind"],
    { readonly name: string; readonly schema: JsonSchema }
  >
> = {
  reflect: { name: "reflection", schema: REFLECTION_SCHEMA },
  cards: { name: "cards", schema: CARDS_SCHEMA },
  "segment-alternatives": { name: "alternatives", schema: ALTERNATIVES_SCHEMA },
};
