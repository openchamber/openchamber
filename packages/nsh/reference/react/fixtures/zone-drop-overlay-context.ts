import { zoneDropOverlayState } from "../../../src/ui/zone-drop-overlay.states";

const url = new URL(location.href);
const state = zoneDropOverlayState(url.searchParams.get("unit") ?? undefined);
if (state.inContextWindow) {
  url.searchParams.set("contextWindow", "fixture-window");
  history.replaceState(null, "", url);
}
