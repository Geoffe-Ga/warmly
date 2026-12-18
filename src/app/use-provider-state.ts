import { useEffect, useState } from "preact/hooks";

import type { ProviderState } from "../ai/gateway";
import { useServices } from "./services";

/**
 * Which AI provider is connected, kept current: the person's saved key
 * chooses it, and saving, deleting or syncing a key changes it while a
 * screen is open (ADR-0023). Makes no AI call and no network call.
 *
 * @returns The provider's state now.
 */
export function useProviderState(): ProviderState {
  const { ai } = useServices();
  const [state, setState] = useState(() => ai.state());
  useEffect(() => {
    const update = (): void => {
      setState(ai.state());
    };
    const stop = ai.subscribe(update);
    update();
    return stop;
  }, [ai]);
  return state;
}
