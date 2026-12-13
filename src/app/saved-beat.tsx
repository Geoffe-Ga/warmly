/**
 * The moment a save succeeds, for the heart beside the app's name (issue
 * #159, pick 9 of the look in #154).
 *
 * A screen that has just stored the person's writing announces it; the
 * heart in the top bar beats twice. Nothing is carried: no ID, no count,
 * no text, only that it happened. It is decoration and is never the way
 * a person learns that their work is saved: the words on the screen are.
 * Nothing here uses a timer.
 */
import { createContext } from "preact";
import { useContext, useEffect, useRef, useState } from "preact/hooks";

/** See the module comment. */
export interface SavedBeat {
  /** A save has just succeeded. */
  announce(): void;
  /**
   * Be told of each save from now on.
   *
   * @returns A function that stops the listener being called.
   */
  subscribe(listener: () => void): () => void;
}

/**
 * Make a signal with no listeners.
 *
 * @returns The signal.
 */
export function createSavedBeat(): SavedBeat {
  const listeners = new Set<() => void>();
  return {
    announce: () => {
      for (const listener of [...listeners]) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Provided by `App`; the default has no listener, so a stray save is lost. */
export const SavedBeatContext = createContext<SavedBeat>(createSavedBeat());

/**
 * Announce a save each time `saved` becomes true after this screen was
 * shown. A screen that opens already saved announces nothing: only a save
 * that happens while it is open counts.
 *
 * @param saved - Whether the latest save has succeeded.
 */
export function useAnnounceSaved(saved: boolean): void {
  const beat = useContext(SavedBeatContext);
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current && saved) {
      beat.announce();
    }
    shown.current = true;
  }, [beat, saved]);
}

/**
 * How many saves have been announced since the caller was put on the page.
 * It starts at zero each time, so a heart that has just appeared never
 * beats for a save made before it was there.
 *
 * @returns The count.
 */
export function useSavedBeats(): number {
  const beat = useContext(SavedBeatContext);
  const [count, setCount] = useState(0);
  useEffect(
    () =>
      beat.subscribe(() => {
        setCount((was) => was + 1);
      }),
    [beat],
  );
  return count;
}

/**
 * The name of one of two identical animations, taken in turn. A browser
 * runs an animation again only when its name changes, so alternating two
 * names restarts it with no timer and no forced layout.
 *
 * @param count - How many times the animation has been asked for.
 * @returns `"a"` or `"b"`; `undefined` before the first time.
 */
export function turn(count: number): "a" | "b" | undefined {
  if (count === 0) {
    return undefined;
  }
  return count % 2 === 1 ? "a" : "b";
}
