import { View } from "nsh";

import { CommitSection } from "../../src/ui/commit-section";
import { commitSectionStates } from "../../src/ui/commit-section.states";
import { probe } from "../probe";

export function CommitSectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {commitSectionStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <CommitSection testID={id} {...props} onCommitMessageChange={probe(`${id}:onCommitMessageChange`)} onInsertHighlights={probe(`${id}:onInsertHighlights`)} onGenerateMessage={probe(`${id}:onGenerateMessage`)} onCommit={probe(`${id}:onCommit`)} onCommitAndPush={probe(`${id}:onCommitAndPush`)} onOpenGitmojiPicker={probe(`${id}:onOpenGitmojiPicker`)} />
        </View>
      ))}
    </View>
  );
}
