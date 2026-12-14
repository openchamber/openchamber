import { View } from "nsh";

import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";

import { SelectionCommentInput } from "../../src/ui/selection-comment-input";
import { selectionCommentInputStates } from "../../src/ui/selection-comment-input.states";
import { probe } from "../probe";

const NO_IMAGE_PASTE: CommentImagePaste = {
  takePastedImages: () => null,
  attachCitedImages: () => Promise.resolve(),
  discardPastedImages: () => undefined,
  snapshotPastedImages: () => new Map(),
  adoptPastedImages: () => undefined,
  pendingFilenames: new Set(),
};

export function SelectionCommentInputFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {selectionCommentInputStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SelectionCommentInput testID={id} imagePaste={NO_IMAGE_PASTE} {...props} onChange={probe(`${id}:onChange`)} onSubmit={probe(`${id}:onSubmit`)} onCancel={probe(`${id}:onCancel`)} />
        </View>
      ))}
    </View>
  );
}
