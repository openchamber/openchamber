import "../../src/host/install";

import { host, mount, Text, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useAutoReviewStore } from "@/stores/useAutoReviewStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useMessageQueueStore, type QueuedMessage } from "@/stores/messageQueueStore";
import { applyExtensionWaits } from "@/sync/extension-waits";
import { applyPrWatches } from "@/sync/pr-watch";
import { useSelectionStore } from "@/sync/selection-store";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { markOutsideComposerPick } from "../../src/app/composer/composer-choices";
import { select } from "../../src/state/bind";
import { setStreamingSession } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { holdNextRevert, installComposerSync } from "./composer-sync";

const SESSION = "ses_1";
const DIRECTORY = "/work/app";
const target = { directory: DIRECTORY, sessionKey: SESSION };

installComposerContextProviders();
installComposerSync(DIRECTORY, [{
  id: SESSION, projectId: "p1", directory: DIRECTORY, title: "Session", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
}]);
const activateLiveCatalog = () => {
  useConfigStore.setState({ ...catalogFor("live"), activeDirectoryKey: DIRECTORY, settingsDefaultsLoaded: true });
};
useConfigStore.setState({ activateDirectory: async () => { if (!host.params.models) activateLiveCatalog(); } });
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateLiveCatalog();
if (host.params.models === "loading") useConfigStore.setState({ providersLoaded: false, agentsLoaded: false, providers: [], agents: [] });
if (host.params.models === "none") useConfigStore.setState({ providers: [], currentProviderId: "", currentModelId: "" });
useMessageQueueStore.setState({ followUpBehavior: host.params.followUp === "steer" ? "steer" : "queue" });
setStreamingSession(SESSION, host.params.idle !== "1");

if (host.params.waits === "1") {
  const startedAt = Date.now();
  const wait = { sessionID: SESSION, directory: null, extension: "Deploy Kit", label: null, startedAt, status: "waiting" as const };
  applyExtensionWaits(1, SESSION, [{ ...wait, waitId: "w1", source: "kit/deploy", title: "Deploy check" }, { ...wait, waitId: "w2", source: "kit/smoke", title: "Smoke test" }]);
  applyPrWatches(1, SESSION, [{ sessionID: SESSION, directory: DIRECTORY, url: "https://github.com/acme/app/pull/7", number: 7, title: "Retry fix", status: "pending", startedAt }]);
  useAutoReviewStore.getState().applyUpdate({ revision: 1, originalSessionID: SESSION, directory: DIRECTORY, run: {
    originalSessionID: SESSION, reviewSessionID: "ses_review", directory: DIRECTORY, status: "running", step: "review", round: 1, maxRounds: 3, startedAt, updatedAt: startedAt,
  } }, getRuntimeKey());
}

if (host.params.recorded) {
  const [providerID, id] = host.params.recorded.split("/");
  const { providers } = catalogFor("live");
  opencodeClient.getSession = async (sessionID) => ({
    id: sessionID, projectID: "p1", title: "Session", directory: DIRECTORY, location: { directory: DIRECTORY }, model: { providerID, id }, time: { created: 1, updated: 1 },
  });
  opencodeClient.getProvidersForConfig = async () => ({ providers, models: providers.flatMap(({ models }) => models.map((model) => ({ ...model, type: "chat" as const }))) });
}
opencodeClient.getLocationAvailability = async () => "available";
opencodeClient.addSessionNote = async (note) => { probe(`note:${note.text.includes("Rename this") ? "comment" : "other"}`)(); };

type Item = Omit<QueuedMessage, "attachments"> & { clientKey?: string; attachments: object[] };
let items: Item[] = [];
let releaseRevert = () => {};
let revision = 0;
let refuseNext = false;
const nativeFetch = globalThis.fetch;
const answer = (extra: { item?: Item; items?: Item[]; itemId?: string } = {}) => new Response(JSON.stringify({
  revision: ++revision, session: { sessionId: SESSION, directory: DIRECTORY, items, sendingId: null }, ...extra,
}), { headers: { "content-type": "application/json" } });

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input), "http://stand.invalid");
  if (!pathname.startsWith("/api/message-queue/")) return nativeFetch(input, init);
  const method = (init?.method ?? "GET").toUpperCase();
  const [action = "", itemId = "", verb = ""] = pathname.split("/").slice(5);
  if (refuseNext) {
    refuseNext = false;
    return new Response("{}", { status: 500 });
  }
  if (method === "POST" && action === "items" && !itemId) {
    // SAFETY: packages/ui's queue store posts the item in the server's own shape.
    const { item, clientKey } = JSON.parse(String(init?.body)) as { item: Item; clientKey: string };
    const id = `item-${revision}`;
    items = [...items, { ...item, id, clientKey, createdAt: revision }];
    probe(`queued:${item.text}:${item.context?.length ?? 0}:${item.attachments.length}:${item.sendConfig?.keepSessionModel === true ? "session" : "picked"}`)();
    return answer({ itemId: id });
  }
  if (action === "take") {
    const all = items;
    items = [];
    return answer({ items: all });
  }
  if (verb === "take") {
    const item = items.find((entry) => entry.id === itemId);
    items = items.filter((entry) => entry.id !== itemId);
    return item ? answer({ item }) : new Response("{}", { status: 404 });
  }
  if (method === "DELETE") items = items.filter((entry) => entry.id !== itemId);
  return answer();
};

const allDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
const comments = () => {
  allDrafts();
  return useInlineCommentDraftStore.getState().getDrafts(target).length;
};

mount(() => (
  <View class="flex-1 bg-background">
    <ComposerHost sessionId={SESSION} directory={DIRECTORY} draft={false} testID="composer-host" />
    <Button testID="turn-ends" label="The turn ends" onPress={() => setStreamingSession(SESSION, false)} />
    <Button testID="turn-starts" label="A turn starts" onPress={() => setStreamingSession(SESSION, true)} />
    <Button testID="hold-revert" label="Hold the next revert" onPress={() => { releaseRevert = holdNextRevert(); }} />
    <Button testID="release-revert" label="Let the revert through" onPress={() => releaseRevert()} />
    <Button testID="refuse-queue" label="Refuse the next queue request" onPress={() => { refuseNext = true; }} />
    <Button testID="pick-then-reload" label="Pick a model, then reload behind another chat's" onPress={() => {
      useSelectionStore.getState().saveSessionAgentSelection(SESSION, "live-agent");
      useSelectionStore.getState().saveSessionModelSelection(SESSION, "live-provider", "live-model");
      markOutsideComposerPick(SESSION);
      useConfigStore.setState({ providersLoaded: false, providers: [], currentProviderId: "other-provider", currentModelId: "other-model" });
    }} />
    <Button testID="add-comment" label="Add comment" onPress={() => useInlineCommentDraftStore.getState().addDraft(target, {
      source: "file", fileLabel: "src/app.ts", startLine: 3, endLine: 5, code: "const answer = 41", language: "ts", text: "Rename this",
    })} />
    <Text testID="comments">{() => `comments ${comments()}`}</Text>
    <Toaster />
  </View>
));
