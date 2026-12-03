// Small, plain-JSON slice of "where was the user" navigation state, persisted
// independently from the CLJS app-db's own localStorage dump (that one
// serializes the *entire* re-frame db through pr-str/read-string, so any
// non-EDN-safe value anywhere in it silently breaks restoration of everything
// at once — this can't suffer that). Shared by dashboard.tsx and any detail
// view that wants to remember its own sub-tab across a refresh; writes merge
// into the stored object so independent components don't clobber each other.
const NAV_STATE_KEY = "pm-dashboard-nav";

export function readNavState(): Record<string, any> {
  try {
    const raw = localStorage.getItem(NAV_STATE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function writeNavState(patch: Record<string, any>) {
  try {
    const current = readNavState();
    localStorage.setItem(NAV_STATE_KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // localStorage unavailable (private mode, quota, ...) — navigation just won't persist.
  }
}
