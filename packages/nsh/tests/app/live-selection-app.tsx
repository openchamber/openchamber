import "../../src/host/install";

import { keymap, mount, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useInputStore } from "@/sync/input-store";

import { probe } from "../../harness/probe";
import { invokeActiveSelectionAddToChat } from "../../src/app/chat/selection-toolbar";
import { createPartSelection, liveSelectionMenuProps } from "../../src/chat/live-selection";
import { select } from "../../src/state/bind";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { TextSelectionMenu } from "../../src/ui/text-selection-menu";

const target = { directory: "/work/app", sessionKey: "ses_1" };

bridgeI18n();
// The session runs in a project; the notes writer is the server's side, recorded.
useProjectsStore.setState({ projects: [{ id: "proj_app", path: "/work/app" }] });
useProjectContextStore.setState({
  createNote: async (project, value) => {
    probe(`note:${project.id}:${value.source ?? ""}:${value.origin?.sessionId ?? ""}:${value.body}`)();
    return { id: "note_1", body: value.body, createdAt: 1, updatedAt: 1, source: value.source ?? "selection", pinned: false };
  },
});
// The composer on screen publishes its address, as ComposerHost does.
useInputStore.getState().setComposerAddress({ inline: target, attachments: null });

const box = signal<ViewRef | null>(null);
// What PartText's selection event hands TextRow, played by a button: the test driver cannot drag a selection.
const selection = createPartSelection(() => "msg_answer");
const allDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
const quotes = () => {
  allDrafts();
  return useInlineCommentDraftStore.getState().getDrafts(target).map((draft) => `${draft.source}:${draft.fileLabel}:${draft.code}`).join("|");
};
const pendingText = select(useInputStore, (state) => state.pendingInputText);
const btwRequest = select(useInputStore, (state) => state.pendingBtwComposerRequest);

// The press that goes down on the menu clears the text view's selection before it is released.
keymap.bind("f9", () => selection.report("", { left: 0, top: 0, width: 0, height: 0 }), { forFocus: true, when: "always", overFocused: true });

mount(() => (
  <View class="flex-1 bg-background p-10">
    <View ref={box.set} class="h-20 w-80"><Text>The answer, with the quoted words in it.</Text></View>
    <TextSelectionMenu {...liveSelectionMenuProps(() => "ses_1", () => "/work/app")} testID="menu" containerRef={box} readingKey="msg_answer" textSelection={selection.driver} />
    <Button testID="select" label="Select" onPress={() => selection.report("the quoted words", { left: 200, top: 300, width: 120, height: 20 })} />
    <Button testID="deselect" label="Deselect" onPress={() => selection.report("", { left: 0, top: 0, width: 0, height: 0 })} />
    <Button testID="scroll" label="Scroll" onPress={() => selection.moveTo({ left: 200, top: 340, width: 120, height: 20 })} />
    <Button testID="shortcut" label="Add to chat shortcut" onPress={() => probe(invokeActiveSelectionAddToChat() ? "added" : "nothing")()} />
    <Text testID="quotes">{`quotes ${quotes()}`}</Text>
    <Text testID="pending">{`pending ${pendingText() ?? ""}`}</Text>
    <Text testID="btw">{`btw ${btwRequest()?.text ?? ""}`}</Text>
  </View>
));
