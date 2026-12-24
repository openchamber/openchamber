import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { FoldLabel, foldClauses } from "../../src/chat/FoldLabel";
import { initializeLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";

void initializeLocale();

const work = { explored: false, searchedWeb: false, subagents: 0, files: 0, additions: 0, deletions: 0, countsComplete: true, steps: 1 };

let frames: ((time: number) => void)[] = [];
let time = performance.now();
globalThis.requestAnimationFrame = (run) => frames.push(run);
const step = () => {
  time += 16;
  const due = frames;
  frames = [];
  for (const run of due) run(time);
};

function FoldLabelApp() {
  const commands = signal(0);
  const more = () => commands.set(commands() + 1);
  return (
    <View class="flex-1 bg-background">
      <Button testID="more" label="More work" onPress={more} />
      <Button testID="step" label="Next frame" onPress={step} />
      <View testID="label" class="flex-row">
        <FoldLabel rowKey="fold" clauses={() => foldClauses({ ...work, commands: commands() }, commands() === 0, 0)} />
      </View>
    </View>
  );
}

mount(FoldLabelApp);
