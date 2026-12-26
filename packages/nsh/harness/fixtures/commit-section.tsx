import { host, signal, View } from "nsh";

import { CommitSection } from "../../src/ui/commit-section";
import { commitSectionStates } from "../../src/ui/commit-section.states";
import { probe } from "../probe";

function LiveCommitSection() {
  const message = signal("");
  return (
    <View testID="fixture" class="w-[420px] bg-background p-4 text-foreground">
      <CommitSection testID="commit-section-live" stagedCount={1} commitMessage={message()} onCommitMessageChange={(value) => message.set(value)}
        generatedHighlights={[]} onInsertHighlights={probe("live:insert")} onGenerateMessage={probe("live:generate")} isGeneratingMessage={false}
        onCommit={() => probe(`live:commit:${message()}`)()} onCommitAndPush={probe("live:push")} commitAction={null} gitmojiEnabled={false}
        onOpenGitmojiPicker={probe("live:gitmoji")} collapsible />
    </View>
  );
}

export function CommitSectionFixture() {
  if (host.params.live === "true") return <LiveCommitSection />;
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
