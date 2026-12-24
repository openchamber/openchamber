import "../../src/host/install";

import { host, mount, Storage, View } from "nsh";

import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useUIStore } from "@/stores/useUIStore";

import { SETTINGS_PAGES } from "../../src/app/settings-pages";
import { bridgeI18n } from "../../src/state/i18n-bridge";

bridgeI18n();

const API = "/api/openchamber/spaces";
const scenario = String(host.params.scenario ?? "places");
const docker = { id: "docker", machine: null, available: true, hostIsolation: true, version: "29.0", setup: null };
const machine = { id: "docker-ssh", machine: "build-box", available: false, code: "machine_unreachable", message: "no route", hostIsolation: true, version: null, setup: null };
const space = (id: string, name: string, state: SpaceEntry["state"], placeId: string): SpaceEntry => ({
  id, name, state, placeId, machine: null, projectDirectory: "/work/a", directory: null, projectFolder: { path: null, found: null },
  stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
});
const spaces = scenario === "empty" ? [] : [
  space("000000000001", "Docs", "running", "docker"),
  space("000000000002", "Build", "exited", "docker"),
  space("000000000003", "Old prototype", "missing", "docker"),
  space("000000000004", "Far away", "running", "docker-ssh"),
];
const reads: string[] = [];
const json = <T,>(body: T, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input) => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (!pathname.startsWith(API)) return json({}, 404);
  const route = pathname.slice(API.length);
  reads.push(route);
  void Storage.setItem("space-places.reads", JSON.stringify(reads));
  if (route === "/places") {
    if (scenario === "failed" && reads.filter((read) => read === route).length === 1) return json({ code: "space_busy", message: "busy" }, 503);
    return json({ places: scenario === "empty" ? [docker] : [docker, machine] });
  }
  if (route === "/places/docker/disk") {
    return json({ imageBytes: 1_600_000_000, imagePulling: false, imageFailure: null, toolsBytes: 0, spacesBytes: 400_000_000, bytesBySpace: {}, freeBytes: 0, freesImage: false });
  }
  if (route === "/switch") return json({ enabled: true, spaces: [] });
  if (route === "/idle-stop") return json({ enabled: false, hours: 24 });
  if (route !== "") return json({}, 404);
  return scenario === "journey" ? json({ code: "space_busy", message: "busy" }, 503) : json({ spaces });
};

export function App() {
  useUIStore.setState({ isolatedSpacesEnabled: true, isMobile: false });
  const Page = SETTINGS_PAGES["isolated-spaces"];
  return <View class="h-full w-full bg-background"><Page testID="page" /></View>;
}

mount(App);
