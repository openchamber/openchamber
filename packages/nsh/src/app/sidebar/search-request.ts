import { untracked } from "nsh";

import { focusedField } from "../../host/focus";

// React's open_session_list shortcut dispatches `openchamber:sidebar-session-search` on the window
// and the sidebar's useSessionSearchEffects listens for it. NSH's shortcut and sidebar are both in
// this app, so they meet here instead of on a window event.
const listeners = new Set<() => void>();
let waiting: { field: ReturnType<typeof focusedField> } | null = null;

export function requestSidebarSessionSearch(): void {
  waiting = listeners.size === 0 ? { field: untracked(focusedField) } : null;
  for (const listener of [...listeners]) listener();
}

export function subscribeSidebarSessionSearch(listener: () => void): () => void {
  listeners.add(listener);
  const asked = waiting;
  waiting = null;
  if (asked) queueMicrotask(() => { if (listeners.has(listener) && untracked(focusedField) === asked.field) listener(); });
  return () => {
    listeners.delete(listener);
  };
}
