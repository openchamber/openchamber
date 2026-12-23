import "../../src/host/install";

import { mount, Text, View } from "nsh";

import { useBtwStore } from "@/stores/useBtwStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { opencodeClient } from "@/lib/opencode/client";
import { usePermissionHookStore } from "@/stores/usePermissionHookStore";
import { useInputStore } from "@/sync/input-store";
import { createInputHistoryIdentity, createInputHistorySubmission, selectInputHistoryEntries, useInputHistoryStore } from "@/stores/useInputHistoryStore";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { btwActions } from "../../src/app/btw/btw-actions";
import { btwPendingComposerKey } from "../../src/app/btw/btw-state";
import { pendingPrompts } from "../../src/chat/pending-prompts";
import { select, track } from "../../src/state/bind";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { Button } from "../../src/ui/button";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { Toaster } from "../../src/ui/sonner";
import { holdNextPrompt, installComposerSync } from "./composer-sync";

const SESSION = "ses_parent";
const DIRECTORY = "/work/app";
const FORK = "ses_fork";

installComposerContextProviders();
installComposerSync(DIRECTORY);
const activateLiveCatalog = () => {
  useConfigStore.setState({ ...catalogFor("live"), activeDirectoryKey: DIRECTORY, settingsDefaultsLoaded: true });
};
// The directory subscription can activate a catalog after the fixture has mounted.
// There is no server to load it from in this app.
useConfigStore.setState({
  activateDirectory: async (directory) => {
    if (directory === DIRECTORY) activateLiveCatalog();
  },
});
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateLiveCatalog();

// The server's side of /btw: the fork starts at once (or fails once when asked), and promote and
// destroy say they ran; what the composer hands them is recorded.
let failNextStart = false;
btwActions.start = async (input) => {
  probe(`start:${input.parentSessionId}:${input.question}:${input.directory}`)();
  probe(`start-mode:${input.permissionMode ?? "default"}`)();
  if (failNextStart) {
    failNextStart = false;
    throw new Error("the fork failed");
  }
  const session = {
    id: FORK, directory: DIRECTORY, projectID: "project", title: "btw", cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  return { session, boundaryMessageID: "msg_boundary" };
};
btwActions.sendInto = async (input) => {
  probe(`send-into:${input.sessionId}:${input.text}:${input.notes.length}`)();
};
btwActions.promote = async (ref) => {
  probe(`promote:${ref.parentSessionId}:${ref.btwSessionId}`)();
  useBtwStore.getState().clearPanelState(ref.parentSessionId);
};
btwActions.destroy = async (ref) => {
  probe(`destroy:${ref.parentSessionId}:${ref.btwSessionId}`)();
  useBtwStore.getState().clearPanelState(ref.parentSessionId);
  return true;
};

usePermissionHookStore.setState({ refresh: async () => undefined });
opencodeClient.getSession = async (id) => {
  probe(`mode-of:${id}`)();
  throw new Error("offline");
};

useInputHistoryStore.getState().applyScope("session");
// The parent session's input history holds an earlier prompt.
useInputHistoryStore.getState().appendSubmissions(createInputHistoryIdentity(getRuntimeKey(), DIRECTORY, SESSION), [
  createInputHistorySubmission("Parent prompt", []),
]);
const forkHistory = () => selectInputHistoryEntries(track(useInputHistoryStore), createInputHistoryIdentity(getRuntimeKey(), DIRECTORY, "ses_fork"))
  .map((entry) => entry.text).join("|");

const questionTarget = { directory: DIRECTORY, sessionKey: btwPendingComposerKey(SESSION) };
const allDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
const questionComments = () => {
  allDrafts();
  return useInlineCommentDraftStore.getState().getDrafts(questionTarget).length;
};

const panelOf = select(useBtwStore, (state) => state.byParent[SESSION]);
const state = () => {
  const panel = panelOf();
  return panel ? `pending=${panel.pending === true} collapsed=${panel.collapsed === true} creating=${panel.creating === true}` : "none";
};

mount(() => (
  <View class="flex-1 justify-end bg-background pt-[600px]">
    <ComposerHost sessionId={SESSION} directory={DIRECTORY} draft={false} btw testID="composer-host" />
    <Button testID="hold-prompt" label="Hold the next prompt" onPress={() => { holdNextPrompt(); }} />
    <Button testID="fail-start" label="Fail next start" onPress={() => { failNextStart = true; }} />
    <Button
      testID="pending-auto"
      label="Pending question in auto mode"
      onPress={() => useBtwStore.getState().setPanelState(SESSION, { pendingPermissionMode: "auto" })}
    />
    <Button
      testID="ask-selection"
      label="Ask about selection"
      onPress={() => useInputStore.getState().requestBtwComposer({ parentSessionId: SESSION, text: "> quoted line" })}
    />
    <Button
      testID="comment-question"
      label="Comment for the question"
      onPress={() => useInlineCommentDraftStore.getState().addDraft(questionTarget, {
        source: "file", fileLabel: "src/app.ts", startLine: 3, endLine: 5, code: "const answer = 41", language: "ts", text: "Rename this",
      })}
    />
    <Text testID="question-comments">{`question comments ${questionComments()}`}</Text>
    <Text testID="fork-history">{`fork history ${forkHistory()}`}</Text>
    <Text testID="pending">{() => `pending ${pendingPrompts().map((prompt) => prompt.message.parts.map((part) => part.preview).join("|")).join(",")}`}</Text>
    <Text testID="panel-state">{`panel ${state()}`}</Text>
    <Toaster />
  </View>
));
