/**
 * Everything the app keeps in the browser about a user goes when they log out.
 * New localStorage keys need the "pm-" prefix to be covered; only what is
 * listed in KEPT_KEYS (says nothing about the user) survives.
 */
export const SESSION_KEY = "props-state";
export const DATA_PREFIX = "pm-data:";

const KEPT_KEYS = ["pm-nav-mode", "pm-has-visited", "pm-session-id", "pm-controlling-announcement-dismissed"];

type KeyStore = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

/** null when the browser blocks storage. */
export function browserStorage(): KeyStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function keysOf(store: KeyStore): string[] {
  return Array.from({ length: store.length }, (_, i) => store.key(i)!);
}

export function clearUserData(store: KeyStore | null, { keepSession = false } = {}) {
  if (!store) return;
  for (const key of keysOf(store)) {
    const isSession = key === SESSION_KEY;
    if (isSession ? !keepSession : key.startsWith("pm-") && !KEPT_KEYS.includes(key)) store.removeItem(key);
  }
}
