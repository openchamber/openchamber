import { effect, untracked } from "nsh";

import { refreshSpacesJourney } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { status } from "../../sources/desktop-data";
import { select } from "../../state/bind";

// React's sync-context refreshes the spaces journey whenever the sync stream (re)connects with
// isolated spaces on, so a space's access offer exists before the model picker asks for it. Here
// the connection is the native status and the setting arrives with the settings read: load at the
// first moment both hold, and again after a reconnect.
export function connectSpacesJourney(): void {
  const enabled = select(useUIStore, (state) => state.isolatedSpacesEnabled);
  let ready = false;
  effect(() => {
    const now = status().state === "open" && enabled();
    const wasReady = ready;
    ready = now;
    if (!now || wasReady) return;
    void untracked(() => refreshSpacesJourney().catch(() => undefined));
  });
}
