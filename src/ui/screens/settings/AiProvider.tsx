import type { JSX } from "preact";

import { providerKeysOffered } from "../../../ai/config";
import { useProviderState } from "../../../app/use-provider-state";
import { Card } from "../../components/Card";
import { ProviderKey } from "./ProviderKey";

/**
 * Said with it, where a key can be saved. One saved key connects its
 * provider; two saved keys connect none until one is deleted.
 */
export const HOW_TO_CONNECT =
  "To connect one, save your own API key for it below. If two keys are saved, delete one: Warmly never chooses between them.";

/** Said when no provider is connected. */
export const NO_PROVIDER = "No AI provider connected";

/**
 * The AI provider's state, on the Settings screen (PRD AI-001, AI-015).
 *
 * It says which provider, if any, is connected, and what that means for
 * the person's text. It makes no AI call and no network call. Where the
 * build offers it (`providerKeysOffered`), it also holds the form for the
 * person's own provider key.
 *
 * @param props - `headingId`: an `id` for the card's heading, when a link
 *   on the same page goes to it.
 * @returns The card.
 */
export function AiProviderCard(props: {
  readonly headingId?: string;
}): JSX.Element {
  const state = useProviderState();
  return (
    <Card
      heading="AI provider"
      {...(props.headingId === undefined ? {} : { headingId: props.headingId })}
    >
      {state.kind === "none" ? (
        <>
          <p>
            <strong>{NO_PROVIDER}</strong>
          </p>
          <p>
            Warmly works without one. Journaling and search use no AI, and what
            you write stays encrypted so that only you can read it.
          </p>
          {providerKeysOffered() && <p>{HOW_TO_CONNECT}</p>}
        </>
      ) : (
        <p>
          <strong>Connected: {state.name}</strong>
          {state.standIn &&
            " (built in for testing; it sends nothing anywhere)"}
        </p>
      )}
      <p>
        Reflect and conversation cards send the journal entries you choose to an
        AI provider as readable text. That only ever happens when you ask, and
        you are shown what will be sent and asked each time.
      </p>
      {providerKeysOffered() && <ProviderKey />}
    </Card>
  );
}
