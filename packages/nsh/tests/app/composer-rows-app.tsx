import "../../src/host/install";

import { host, mount, signal, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import { useUIStore } from "@/stores/useUIStore";
import { applyBackgroundShellEvents, replaceDirectoryShells } from "@/sync/background-shells";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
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
useGlobalSessionsStore.getState().upsertSessions([
  record(SESSION, { metadata: { openchamber: host.params.review === "1" ? { reviewOffer: { at: NEWER } } : openchamber } }),
  record(CHILD, { parentID: SESSION }),
]);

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
    <Toaster />
  </View>
));
