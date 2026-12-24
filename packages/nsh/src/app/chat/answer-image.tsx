import { untracked, View } from "nsh";

import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";

import { MESSAGE_COLUMN_WIDTH } from "../../chat/Transcript";
import { drawnWidth } from "../../host/view-image";
import { translate } from "../../lib/i18n";
import { MarkdownContent } from "../../ui/markdown-renderer";
import { toast } from "../../ui/toast";
import type { ActionRow, ActionScope } from "./action-text";
import type { createMessageImage } from "./message-image";

export function createAnswerImage(
  image: ReturnType<typeof createMessageImage>,
  scope: () => ActionScope | null,
  readTexts: (scope: ActionScope, row: ActionRow, wholeTurn: boolean) => Promise<string[]>,
) {
  const share = async (row: ActionRow) => {
    const source = scope();
    if (!source) return;
    const width = drawnWidth(`transcript-row-${row.key}`) ?? MESSAGE_COLUMN_WIDTH;
    const outcome = await image.deliver(`message-${row.messageId}.png`, width, async () => {
      const segments = await readTexts(source, row, true);
      if (segments.length === 0) throw new Error("The answer has no text");
      return () => (
        <View class="gap-1 py-1">
          {segments.map((text) => (
            <MarkdownContent content={fenceUiBlocks(text)} singleTilde={false} purpose="image" uiBlocks enableFileReferences={false} />
          ))}
        </View>
      );
    });
    if (outcome) toast[outcome.tone](translate(outcome.key));
  };

  return (row: () => ActionRow) => (image.available ? { target: image.target(), share: () => share(untracked(row)) } : undefined);
}
