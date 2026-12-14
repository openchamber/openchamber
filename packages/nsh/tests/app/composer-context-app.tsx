import "../../src/host/install";

import { mount, signal, Text, untracked, View } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";

import { probe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { select } from "../../src/state/bind";
import { Button } from "../../src/ui/button";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";

const SESSION = "ses_1";
const DIRECTORY = "/work/app";
const target = { directory: DIRECTORY, sessionKey: SESSION };
const visible = signal(true);

installComposerContextProviders();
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
    <Button testID="toggle-composer" label="Toggle composer" onPress={() => visible.update((shown) => !shown)} />
    <Button testID="add-comment" label="Add comment" onPress={addComment} />
    <Button testID="fail-note" label="Fail next note" onPress={() => { failNextNote = true; }} />
    <Button testID="hold-live-note" label="Hold the next note" onPress={() => {
      heldNote = new Promise<void>((resolve) => { finishNote = resolve; });
    }} />
    <Button testID="finish-live-note" label="Finish the held note" onPress={() => finishNote()} />
    <Text testID="drafts">{`drafts ${count()}`}</Text>
  </View>
));
