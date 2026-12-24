import "../../src/host/install";

import { mount, Storage, Text, View } from "nsh";

import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { select } from "../../src/state/bind";
import { SpaceDialogHosts } from "../../src/ui/space-dialog-hosts";
import { SpaceRowHost } from "../../src/ui/space-row-host";

bridgeI18n();

const space = (id: string, name: string, state: SpaceEntry["state"], accessFailures: SpaceEntry["accessFailures"] = []): SpaceEntry => ({
  id, name, state, placeId: "docker", machine: null, projectDirectory: null, directory: null, projectFolder: { path: null, found: null },
  stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null, needsAccess: [], accessFailures, damage: null, setup: null,
});
const spaces = [
  space("000000000001", "Docs", "running", [{ provider: "openai", code: "login_expired", message: "expired" }]),
  space("000000000003", "Old prototype", "missing"),
];
const requests: string[] = [];
const json = <T,>(body: T, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (init?.method === "DELETE") {
    requests.push(url.search);
    void Storage.setItem("space-live.deletes", JSON.stringify(requests));
    return url.search === ""
      ? json({ code: "chats_not_saved", message: "not saved", failed: 1, tooLarge: [] }, 409)
      : json({ code: "space_busy", message: "busy" }, 503);
  }
  if (url.pathname.endsWith("/disk")) {
    return json({ imageBytes: 0, imagePulling: false, imageFailure: null, toolsBytes: 0, spacesBytes: 0, bytesBySpace: { "000000000001": 250_000_000 }, freeBytes: 0, freesImage: false });
  }
  return url.pathname === "/api/openchamber/spaces" ? json({ spaces }) : json({}, 404);
};

export function App() {
  useUIStore.setState({ isolatedSpacesEnabled: true, isMobile: false });
  useSpacesStore.getState().applyJourney(spaces, 0);
  const journey = select(useSpacesStore, (state) => Array.from(state.journey?.values() ?? []));
  return (
    <View class="h-full w-full bg-background p-4">
      <Each of={journey()} key={(entry) => entry.id}>
        {(entry) => <SpaceRowHost testID={`row-${entry().id}`} statusTestID={`status-${entry().id}`} entry={entry()} actions="menu" />}
      </Each>
      <View testID="sheet" role="button" onPress={() => useSpacesStore.getState().openActionsSheet("000000000001")}><Text>sheet</Text></View>
      <SpaceDialogHosts />
    </View>
  );
}

mount(App);
