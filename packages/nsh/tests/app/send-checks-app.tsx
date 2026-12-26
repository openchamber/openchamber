import "../../src/host/install";

import { host, mount, View } from "nsh";

import { useGuestResolveHostStore } from "@/lib/guests/run-command";
import { useGuestsStore } from "@/lib/guests/store";
import { opencodeClient } from "@/lib/opencode/client";
import { useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useMessageQueueStore, type QueuedMessage } from "@/stores/messageQueueStore";
import { useAutoReviewStore } from "@/stores/useAutoReviewStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { setStreamingSession } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const SESSION = "ses_1";
const SPACE = "0000000000a1";
const PROJECT = "/work/app";
const draft = host.params.draft === "1";
const directory = host.params.space ? `/spaces/${SPACE}/work` : PROJECT;

installComposerContextProviders();
installComposerSync(directory, [{
  id: SESSION, projectId: "p1", directory, title: "Session", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
}]);
const showCatalog = (scope: string) => useConfigStore.setState({ ...catalogFor(scope), activeDirectoryKey: directory, settingsDefaultsLoaded: true });
useConfigStore.setState({ activateDirectory: async () => undefined });
useDirectoryStore.getState().setDirectory(directory, { showOverlay: false });
showCatalog("live");
if (host.params.model === "none") useConfigStore.setState({ currentProviderId: "", currentModelId: "" });
useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }], activeProjectId: "p1" });
if (draft) {
  useSessionUIStore.setState((state) => ({
    newSessionDraft: { ...state.newSessionDraft, open: true, target: "project", selectedProjectId: "p1", directoryOverride: directory, preserveDirectoryOverride: true },
  }));
}

const space = (state: SpaceEntry["state"]): SpaceEntry => ({
  id: SPACE, name: "Docs", state, placeId: "docker", machine: null, projectDirectory: PROJECT, directory, projectFolder: { path: PROJECT, found: true },
  stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
});
let spaceState: SpaceEntry["state"] = host.params.space === "missing" ? "missing" : "exited";
if (host.params.space) useSpacesStore.getState().applyJourney([space(spaceState)], 0);
if (host.params.login === "expired") useAuthSessionStore.getState().markExpired();

if (host.params.extension === "1") {
  useGuestsStore.setState({ status: "ready", runtimeKey: getRuntimeKey(), guests: [{
    id: "mate", name: "Mate", icon: "apps", version: "1.0.0", entry: "page.html", source: "path", storageId: "mate",
    capabilities: { requested: [], granted: [] }, commands: [{ name: "mate" }],
  }] });
  useGuestResolveHostStore.subscribe((state) => { if (state.guestId) probe(`resolving:${state.guestId}`)(); });
}

opencodeClient.getLocationAvailability = async () => "available";
opencodeClient.createSession = async () => {
  probe("created")();
  throw new Error("Not in this test");
};

let answerStart: (started: boolean) => void = () => {};
let items: Array<Omit<QueuedMessage, "attachments"> & { attachments: object[] }> = [];
let revision = 0;
const nativeFetch = globalThis.fetch;
const json = <T,>(body: T, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const queue = (extra: { itemId?: string } = {}) => json({ revision: ++revision, session: { sessionId: SESSION, directory, items, sendingId: null }, ...extra });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid");
  if (pathname === `/api/openchamber/spaces/${SPACE}/start`) {
    probe("start")();
    const started = await new Promise<boolean>((resolve) => { answerStart = resolve; });
    if (!started) return json({ code: "place_unavailable", message: "no" }, 503);
    spaceState = "running";
    return json(space(spaceState));
  }
  if (pathname === "/api/openchamber/spaces") return json({ spaces: [space(spaceState)] });
  if (!pathname.startsWith("/api/message-queue/")) return nativeFetch(input, init);
  const [action = "", itemId = "", verb = ""] = pathname.split("/").slice(5);
  if (init?.method === "POST" && action === "items" && !itemId) {
    // SAFETY: packages/ui's queue store posts the item in the server's own shape.
    const { item } = JSON.parse(String(init.body)) as { item: (typeof items)[number] };
    items = [...items, { ...item, id: "item-0", createdAt: 1 }];
    return queue({ itemId: "item-0" });
  }
  if (action === "take") {
    probe("taken")();
    const taken = items;
    items = [];
    return json({ revision: ++revision, session: { sessionId: SESSION, directory, items, sendingId: null }, items: taken });
  }
  if (verb === "take") probe("taken")();
  return queue();
};
if (host.params.working === "1") {
  useMessageQueueStore.setState({ followUpBehavior: "queue" });
  setStreamingSession(SESSION, true);
}
if (host.params.review === "1") {
  useMessageQueueStore.setState({ followUpBehavior: "steer" });
  useAutoReviewStore.getState().applyUpdate({ revision: 1, originalSessionID: SESSION, directory, run: {
    originalSessionID: SESSION, reviewSessionID: "ses_review", directory, status: "running", step: "review", round: 1, maxRounds: 3, startedAt: 1, updatedAt: 1,
  } }, getRuntimeKey());
}

mount(() => (
  <View class="flex-1 bg-background">
    <ComposerHost sessionId={draft ? null : SESSION} directory={directory} draft={draft} testID="composer-host" />
    <Button testID="signed-in" label="Signed in" onPress={() => useAuthSessionStore.getState().markAuthenticated()} />
    <Button testID="started" label="The space started" onPress={() => answerStart(true)} />
    <Button testID="start-failed" label="The space did not start" onPress={() => answerStart(false)} />
    <Button testID="other-model" label="Another model" onPress={() => showCatalog("other")} />
    <Button testID="turn-ends" label="The turn ends" onPress={() => setStreamingSession(SESSION, false)} />
    <Button testID="starter" label="Starter" onPress={() => useInputStore.getState().requestPresetSubmit("Look around", "skill")} />
    <Toaster />
  </View>
));
