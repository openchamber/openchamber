import "../../src/host/install";

import { host, mount, signal, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { requestOpenCodeTrust, settleOpenCodeTrust } from "@/lib/opencodeTrust";
import { clearWorktreeBootstrapState, setWorktreeBootstrapState } from "@/lib/worktrees/worktreeBootstrap";
import { createMessageQueueTarget, getMessageQueueKey, useMessageQueueStore, type QueuedMessage } from "@/stores/messageQueueStore";
import { useAutoReviewStore } from "@/stores/useAutoReviewStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useExtensionWaitsStore } from "@/sync/extension-waits";
import { usePrWatchStore } from "@/sync/pr-watch";

import { probe } from "../../harness/probe";
import { ReadOnlySessionRows } from "../../src/app/composer/read-only-rows";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { ComposerSlot } from "../../src/ui/composer-slot";
import { Toaster } from "../../src/ui/sonner";
import { installComposerSync } from "./composer-sync";

const FILLED = host.params.rows === "1";
const SESSION = "ses_child";
const DIRECTORY = "/work/app";
installComposerSync(DIRECTORY);

const goal = { id: "goal", objective: "Fix the flaky test", status: "active", tokensUsed: 0, turnsUsed: 1, createdAt: 1, updatedAt: 1 };
const record: Session = {
  id: SESSION, projectID: "p1", directory: DIRECTORY, title: "Worker", cost: 0, parentID: "ses_parent",
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  metadata: FILLED ? { openchamber: { goal } } : {},
};
opencodeClient.getSession = async () => record;
opencodeClient.listRunningShells = async (directory) => ({
  directory, shells: FILLED ? [{ id: "sh_1", sessionID: SESSION, command: "sleep 600", file: "/tmp/sh_1", startedAt: 1 }] : [],
});

const queued = (id: string, content: string): QueuedMessage => ({ id, content, text: content, createdAt: 1 });
const target = createMessageQueueTarget(SESSION, DIRECTORY, getRuntimeKey());
useMessageQueueStore.setState({ removeFromQueue: (_target, messageId) => probe(`remove:${messageId}`)() });
const queue = (...messages: QueuedMessage[]) => {
  if (target) useMessageQueueStore.setState({ queuedMessages: { [getMessageQueueKey(target)]: messages } });
};

if (FILLED) {
  useGlobalSessionsStore.getState().upsertSessions([record]);
  setWorktreeBootstrapState(DIRECTORY, { status: "pending", error: null, updatedAt: 1 });
  useAutoReviewStore.setState({ runs: { [`\n${SESSION}`]: {
    originalSessionID: SESSION, reviewSessionID: "ses_review", directory: DIRECTORY, status: "running", step: "review", round: 1, maxRounds: 3, startedAt: 1, updatedAt: 1,
  } } });
  usePrWatchStore.setState({ bySession: new Map([[SESSION, [
    { sessionID: SESSION, directory: DIRECTORY, url: "https://github.com/a/b/pull/7", number: 7, title: "Fix", status: "pending", startedAt: 1 },
  ]]]) });
  useExtensionWaitsStore.setState({ bySession: new Map([[SESSION, [
    { waitId: "w1", sessionID: SESSION, directory: DIRECTORY, source: "extension", extension: "deploy", title: "the deploy", label: null, startedAt: 1, status: "waiting" },
  ]]]) });
  queue(queued("q1", "Then run lint"));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => (String(input instanceof Request ? input.url : input).includes("/api/opencode/trust")
    ? new Response(JSON.stringify({ directory: DIRECTORY, trusted: false, fingerprint: "f", items: [] }), { headers: { "content-type": "application/json" } })
    : realFetch(input, init));
  void requestOpenCodeTrust(DIRECTORY, { deliberate: true });
}

const outside = signal(false);
mount(() => (
  <View class="flex-1 justify-end bg-background">
    <Button testID="skip-trust" label="Skip trust" onPress={() => void settleOpenCodeTrust("skip")} />
    <Button testID="setup-ends" label="Setup ends" onPress={() => clearWorktreeBootstrapState(DIRECTORY)} />
    <Button testID="outside" label="Folder in the banner" onPress={() => outside.set(true)} />
    <Button testID="queue-more" label="Queue another" onPress={() => queue(queued("q1", "Then run lint"), queued("q2", "And commit"))} />
    <ComposerSlot
      testID="slot"
      floatingComposer={false}
      isDesktopExpandedInput={false}
      draftLayoutVisible={false}
      useCompactDraftLayout={false}
      draftPresentationExiting={false}
      showRiders={false}
      showScrollToBottom={false}
      sessionIsWorking={false}
      onResumeToLatest={() => undefined}
      userOwnsScroll={false}
      promptReadOnly
      messageSelectionActive={false}
      currentSessionId={SESSION}
      directory={DIRECTORY}
      isMobile={false}
      permissionCount={0}
      spaceArchiveName={null}
      sessionStatusType="idle"
      active
      scrollToBottomOnSend={() => undefined}
      outsideFolder={outside() ? { name: "app", missing: false } : undefined}
      readOnlyRows={<ReadOnlySessionRows sessionId={SESSION} directory={DIRECTORY} busy={false} folderInBanner={outside()} />}
    />
    <Toaster />
  </View>
));
