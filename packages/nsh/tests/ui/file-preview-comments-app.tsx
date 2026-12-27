import "../../src/host/install";

import { keymap, mount, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useInputStore } from "@/sync/input-store";

import { select } from "../../src/state/bind";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { FilePreviewComments } from "../../src/ui/file-preview-comment-menu";

const target = { directory: "/work/app", sessionKey: "ses_1" };
const CONTENT = "# Guide\n\n- Dogs like long walks\n";

bridgeI18n();
useInputStore.getState().setComposerAddress({ inline: target, attachments: null });

let words: ViewRef | null = null;
const drafts = select(useInlineCommentDraftStore, (state) => state.drafts);
const attached = () => {
  drafts();
  return useInlineCommentDraftStore.getState().getDrafts(target)
    .map((draft) => [draft.source, draft.fileLabel, draft.startLine, draft.endLine, draft.code, draft.text].join("|")).join(";");
};

keymap.bind("f8", () => words?.selectAll(), { forFocus: true, when: "always", overFocused: true });
keymap.bind("f9", () => words?.clearSelection(), { forFocus: true, when: "always", overFocused: true });

mount(() => (
  <View class="flex-1 bg-background p-20">
    <FilePreviewComments testID="preview" filePath="docs/guide.md" fileContent={CONTENT}>
      <View ref={(node: ViewRef) => { words = node; }}><Text>• Dogs like long walks</Text></View>
    </FilePreviewComments>
    <Button testID="elsewhere" label="Elsewhere" onPress={() => undefined} />
    <Text testID="attached">{`attached ${attached()}`}</Text>
  </View>
));
