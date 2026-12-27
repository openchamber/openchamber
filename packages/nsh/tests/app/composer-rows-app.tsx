import "../../src/host/install";

import { host, mount, signal, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { clearWorktreeBootstrapState, setWorktreeBootstrapState } from "@/lib/worktrees/worktreeBootstrap";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import { useUIStore } from "@/stores/useUIStore";
import { applyBackgroundShellEvents, replaceDirectoryShells } from "@/sync/background-shells";
import { setSessionParentResolver, useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { holdSessionCreation } from "../../src/app/composer/first-sends";
import { setStreamingSession } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const SESSION = "ses_1";
const CHILD = "ses_child";
const DIRECTORY = "/work/app";
const NEWER = 9_000_000_000_000;

installComposerContextProviders();
installComposerSync(DIRECTORY, [{
  id: SESSION, projectId: "p1", directory: DIRECTORY, title: "Session", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
}]);
const activateLiveCatalog = () => {
  useConfigStore.setState({ ...catalogFor("live"), activeDirectoryKey: DIRECTORY, settingsDefaultsLoaded: true });
};
useConfigStore.setState({ activateDirectory: async () => activateLiveCatalog() });
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateLiveCatalog();
useUIStore.setState({ sessionReviewOfferEnabled: true });
useMessageQueueStore.setState({ followUpBehavior: "queue" });

const record = (id: string, extra: Partial<Session> = {}): Session => ({
  id, projectID: "p1", directory: DIRECTORY, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1, idle: 2 }, ...extra,
});
const openchamber = {
  work: { state: "open", suggestDoneAt: NEWER },
  assist: { recap: "", suggestion: "Add a test", forMessageID: "msg_1", generatedAt: NEWER },
};
const goal = { id: "goal", objective: "Fix the flaky test", status: "active", tokensUsed: 0, turnsUsed: 1, createdAt: 1, updatedAt: 1 };
const shownMetadata = () => {
  if (host.params.review === "1") return { reviewOffer: { at: NEWER } };
  return host.params.goal === "1" ? { goal } : openchamber;
};
const chat = record(SESSION, { metadata: { openchamber: shownMetadata() } });
const child = record(CHILD, { parentID: SESSION });
useGlobalSessionsStore.getState().upsertSessions([chat, child]);
opencodeClient.getSession = async (id) => (id === CHILD ? child : chat);
setSessionParentResolver((id) => useGlobalSessionsStore.getState().entityById.get(id)?.parentID ?? undefined);
const working = (...ids: string[]) => useGlobalSessionStatusStore.setState({ activeSessionIds: new Set(ids) });
const setUp = () => setWorktreeBootstrapState(DIRECTORY, { status: "pending", error: null, updatedAt: 1 });

const shell = (id: string, sessionID: string, startedAt: number) => ({ id, sessionID, command: `run ${id}`, file: `/tmp/${id}`, startedAt });
opencodeClient.getLocationAvailability = async () => "available";
opencodeClient.listRunningShells = async (directory) => ({ directory, shells: host.params.shells === "1" ? [shell("one", SESSION, 1), shell("two", CHILD, 2)] : [] });
opencodeClient.stopBackgroundShells = async (request) => { probe(`stop:${request.sessionID}:${request.shells.map(({ shellID }) => shellID).join(",")}`)(); };

const shown = signal(SESSION);
mount(() => (
  <View class="flex-1 bg-background">
    <ComposerHost sessionId={shown()} directory={DIRECTORY} draft={false} testID="composer-host" />
    <Button testID="turn-starts" label="A turn starts" onPress={() => setStreamingSession(SESSION, true)} />
    <Button testID="turn-ends" label="The turn ends" onPress={() => setStreamingSession(SESSION, false)} />
    <Button testID="one-exits" label="One exits" onPress={() => applyBackgroundShellEvents(DIRECTORY, [
      { type: "shell.ended", properties: { shellID: "one", end: { kind: "exited", status: "exited", exit: 0 }, endedAt: 3 } },
    ])} />
    <Button testID="another-chat" label="Another chat's command" onPress={() => replaceDirectoryShells("/work/other", [shell("other", "ses_other", 4)], Number.MAX_SAFE_INTEGER)} />
    <Button testID="subagent-starts" label="A subagent starts" onPress={() => working(CHILD)} />
    <Button testID="other-subagent" label="Another chat's subagent" onPress={() => working("ses_other")} />
    <Button testID="creation-starts" label="The session is being created" onPress={() => holdSessionCreation(SESSION)} />
    <Button testID="setup-starts" label="Setup starts" onPress={setUp} />
    <Button testID="setup-ends" label="Setup ends" onPress={() => clearWorktreeBootstrapState(DIRECTORY)} />
    <Toaster />
  </View>
));
