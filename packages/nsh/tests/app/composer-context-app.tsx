import "../../src/host/install";

import { host, mount, signal, Text, untracked, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { stopPendingResends } from "@/lib/opencode/prompt-resend";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { pendingPrompts } from "../../src/chat/pending-prompts";
import { setStagedRevert } from "../../src/chat/staged-reverts";
import { select } from "../../src/state/bind";
import { Button } from "../../src/ui/button";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { Toaster } from "../../src/ui/sonner";
import { holdNextPrompt, installComposerSync } from "./composer-sync";

const SESSION = "ses_1";
const DIRECTORY = "/work/app";
const target = { directory: DIRECTORY, sessionKey: SESSION };
const visible = signal(true);

installComposerContextProviders();
installComposerSync(DIRECTORY, host.params.listed !== "1" ? [] : [{
  id: SESSION, projectId: "p1", directory: DIRECTORY, title: "Session", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0,
}]);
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

// What the server says about the session's folder, until the test brings the folder back.
let folderMissing = host.params.folder === "missing";
opencodeClient.getLocationAvailability = async () => (folderMissing ? "missing" : "available");

let refusePrompt = () => {};
let failNextNote = false;
let heldNote: Promise<void> | undefined;
let finishNote = () => {};

opencodeClient.addSessionNote = async (note) => {
  if (failNextNote) {
    failNextNote = false;
    throw new Error("the server is down");
  }
  if (heldNote) {
    const pending = heldNote;
    heldNote = undefined;
    probe("live-note-pending")();
    await pending;
  }
  probe(`note:${note.sessionId}:${note.text.includes("Rename this") ? "comment" : "other"}`)();
};

const allDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
const count = () => {
  allDrafts();
  return useInlineCommentDraftStore.getState().getDrafts(target).length;
};

const addComment = () => {
  useInlineCommentDraftStore.getState().addDraft(target, {
    source: "file", fileLabel: "src/app.ts", startLine: 3, endLine: 5, code: "const answer = 41", language: "ts", text: "Rename this",
  });
};

mount(() => (
  <View class="flex-1 bg-background">
    {() => visible() ? untracked(() => (
      <ComposerHost sessionId={SESSION} directory={DIRECTORY} draft={false} testID="composer-host" />
    )) : null}
    {host.params.fields === "2" ? <ComposerHost sessionId={SESSION} directory={DIRECTORY} draft={false} testID="other-host" /> : null}
    <Button testID="toggle-composer" label="Toggle composer" onPress={() => visible.update((shown) => !shown)} />
    <Button testID="add-comment" label="Add comment" onPress={addComment} />
    <Button testID="fail-note" label="Fail next note" onPress={() => { failNextNote = true; }} />
    <Button testID="hold-live-note" label="Hold the next note" onPress={() => {
      heldNote = new Promise<void>((resolve) => { finishNote = resolve; });
    }} />
    <Button testID="finish-live-note" label="Finish the held note" onPress={() => finishNote()} />
    <Button testID="stage-revert" label="Revert to an earlier prompt" onPress={() => setStagedRevert(SESSION, "msg_0")} />
    <Button testID="bring-folder-back" label="Bring the folder back" onPress={() => { folderMissing = false; window.dispatchEvent(new Event("focus")); }} />
    <Button testID="stop-sends" label="Stop" onPress={() => stopPendingResends(SESSION)} />
    <Button testID="hold-prompt" label="Hold the next prompt" onPress={() => { refusePrompt = holdNextPrompt(); }} />
    <Button testID="refuse-prompt" label="Refuse the held prompt" onPress={() => refusePrompt()} />
    <Button testID="lose-connection" label="Lose the connection" onPress={() => useConfigStore.setState({ isConnected: false, probeConnection: async () => false })} />
    <Button testID="restore-connection" label="Restore the connection" onPress={() => useConfigStore.setState({ isConnected: true })} />
    <Text testID="pending">{() => `pending ${pendingPrompts().map((prompt) => prompt.message.parts.map((part) => part.preview).join("|")).join(",")}`}</Text>
    <Text testID="drafts">{`drafts ${count()}`}</Text>
    <Toaster />
  </View>
));
