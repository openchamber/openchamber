// React's open_session_list shortcut dispatches `openchamber:sidebar-session-search` on the window
// and the sidebar's useSessionSearchEffects listens for it. NSH's shortcut and sidebar are both in
// this app, so they meet here instead of on a window event.
const listeners = new Set<() => void>();

export function requestSidebarSessionSearch(): void {
  for (const listener of [...listeners]) listener();
}

export function subscribeSidebarSessionSearch(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
