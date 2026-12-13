/**
 * Whether the server has refused this account because its Creekmasons plan
 * does not include Warmly (ADR-0018). Any request can find out, so it is
 * reported here once and shown once by the app shell. It says nothing about
 * which plan: plan names and prices live on the account app.
 */

/** See the module comment. */
export interface PlanSignal {
  /** Whether the last word from the server was that the plan is missing. */
  required(): boolean;
  /** The server refused a request with `billing.plan_required`. */
  report(): void;
  /** A request has since succeeded: the plan now includes Warmly. */
  clear(): void;
  /**
   * Be told when {@link required} changes.
   *
   * @returns A function that stops the listener being called.
   */
  subscribe(listener: () => void): () => void;
}

/**
 * Make a signal that starts with nothing to say.
 *
 * @returns The signal.
 */
export function createPlanSignal(): PlanSignal {
  const listeners = new Set<() => void>();
  let required = false;
  const set = (value: boolean): void => {
    if (required === value) {
      return;
    }
    required = value;
    for (const listener of [...listeners]) {
      listener();
    }
  };
  return {
    required: () => required,
    report: () => {
      set(true);
    },
    clear: () => {
      set(false);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
