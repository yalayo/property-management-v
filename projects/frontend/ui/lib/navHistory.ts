import { useEffect, useRef } from "react";

// Opening something changes several pieces of state a few milliseconds apart
// (React state here, selected ids in re-frame). Only the settled result
// becomes a history entry.
const SETTLE_MS = 150;

/** Makes the browser's Back and Forward buttons move between places inside
 *  the dashboard. `place` is what is on screen now, `show` brings an earlier
 *  one back. Nothing is recorded until `ready`, so that restoring the last
 *  place after a reload adds no entries. */
export function useNavHistory<Place>(place: Place, ready: boolean, show: (place: Place) => void) {
  const key = JSON.stringify(place);
  const latest = useRef({ place, key, show });
  latest.current = { place, key, show };
  const recordedKey = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const settle = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const now = latest.current;
      const state = { ...window.history.state, dashboardPlace: now.place };
      if (recordedKey.current === null) window.history.replaceState(state, "");
      else if (recordedKey.current !== now.key) window.history.pushState(state, "");
      recordedKey.current = now.key;
    }, SETTLE_MS);
  };

  useEffect(() => {
    if (ready) settle();
  }, [ready, key]);

  useEffect(() => {
    const onPopState = (e: PopStateEvent) => {
      const earlier = e.state?.dashboardPlace;
      if (!earlier) return;
      recordedKey.current = null; // already an entry: update it, don't add one
      latest.current.show(earlier);
      settle();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      clearTimeout(timer.current);
    };
  }, []);
}
