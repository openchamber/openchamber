import { host, mount, signal, Text, View } from "nsh";

import { useCommitCelebration } from "../../../../../src/ported/components/views/git/useCommitCelebration";
import { Toaster } from "../../../../../src/ui/sonner";

function CommitCelebrationFixture() {
  const bursts = signal("");
  const result = signal(false);
  const celebration = useCommitCelebration({
    seed: () => 0,
    now: () => new Date(2026, 9, 28, host.params.late ? 2 : 14, 14),
    triggerFireworks: (options) => {
      if (options) bursts.update((value) => `${value}${options.kind}:${options.origin?.x}:${options.origin?.y};`);
    },
  });
  const origin = { x: 45, y: 27 };
  return (
    <View>
      <View role="button" testID="plain" onPress={() => result.set(celebration.committed({ insertions: 4, deletions: 13 }, {}))}><Text>Plain commit</Text></View>
      <View role="button" testID="delete" onPress={() => result.set(celebration.committed({ insertions: 3, deletions: 415 }, { origin, named: (title) => `Docs: ${title}` }))}><Text>Deletion commit</Text></View>
      <View role="button" testID="commit-push" onPress={() => result.set(celebration.committed({ insertions: 3, deletions: 415 }, { origin, pushAfter: true }))}><Text>Commit and push</Text></View>
      <View role="button" testID="push" onPress={() => celebration.pushed({ deletion: result(), origin })}><Text>Finish push</Text></View>
      <Text>{`deletion:${result()} bursts:${bursts()}`}</Text>
      <Toaster />
    </View>
  );
}

mount(CommitCelebrationFixture);
