import { View } from "nsh";

import type { ParallelComposer } from "@/components/chat/composer/parallel/useParallelComposer";

import { ParallelComposerStrip } from "../../src/ui/parallel-composer-strip";
import { parallelComposerStripStates, parallelProjectOf } from "../../src/ui/parallel-composer-strip.states";
import type { ParallelComposerStripState } from "../../src/ui/parallel-composer-strip.states";
import { probe } from "../probe";

const composerOf = (s: ParallelComposerStripState): ParallelComposer => {
  const on = (name: string) => probe(`${s.id}-${name}`);
  return {
    state: s.composer,
    isActive: true,
    isLaunching: false,
    runCount: 0,
    enter: on("enter"),
    exit: on("exit"),
    addModel: on("add-model"),
    setModelVariant: on("model-variant"),
    incrementModel: on("increment"),
    decrementModel: on("decrement"),
    addVariant: on("add-variant"),
    switchVariant: on("switch-variant"),
    removeVariant: on("remove-variant"),
    setIsolate: on("isolate"),
    setBaseBranch: on("base-branch"),
    setSetupCommands: on("setup"),
    setFuse: on("fuse"),
    launch: async () => on("launch")(),
  };
};

export function ParallelComposerStripFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {parallelComposerStripStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ParallelComposerStrip
            testID={state.id}
            parallel={composerOf(state)}
            project={parallelProjectOf(state.id)}
            isGitRepository={state.isGitRepository}
            resolveSetupCommands={async (project) => {
              probe(`${state.id}-resolve-setup:${project.path}`)();
              return ["bun install"];
            }}
          />
        </View>
      ))}
    </View>
  );
}
