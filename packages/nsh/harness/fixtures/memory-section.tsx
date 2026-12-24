import { signal, View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { MemorySection } from "../../src/ui/memory-section";
import type { MemoryData } from "../../src/ui/memory-section";
import {
  MEMORY_PROJECT,
  MEMORY_VIEWED_AT,
  memoryGlobalEntries,
  memoryProjectDream,
  memoryProjectEntries,
  memorySectionStates,
} from "../../src/ui/memory-section.states";
import type { MemorySectionState } from "../../src/ui/memory-section.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

const dataFor = (projectPath: string | null): MemoryData => {
  const owned = projectPath === MEMORY_PROJECT;
  return {
    global: memoryGlobalEntries,
    project: owned ? memoryProjectEntries : [],
    globalFailed: false,
    projectFailed: false,
    tidyReady: owned,
    error: null,
    dream: { global: null, project: owned ? memoryProjectDream : null },
  };
};

function MemoryFrame(props: { state: MemorySectionState }) {
  const open = signal(props.state.props.openMemoryId);
  const id = props.state.id;
  return (
    <MemorySection
      testID={id}
      {...props.state.props}
      openMemoryId={open()}
      onOpenMemory={(next) => {
        probe(`${id}:open:${next ?? "none"}`)();
        open.set(next);
      }}
      memory={dataFor(props.state.props.projectPath)}
      deleteEntry={(scope, memoryId) => {
        probe(`${id}:delete:${scope}:${memoryId}`)();
        return Promise.resolve(true);
      }}
      saveEntry={(scope, _projectPath, memoryId, patch) => {
        probe(`${id}:save:${scope}:${memoryId}:${patch.title ?? ""}`)();
        return Promise.resolve(true);
      }}
      undoDream={(scope) => {
        probe(`${id}:undo:${scope}`)();
        return Promise.resolve(true);
      }}
      startMemoryTidy={() => {
        probe(`${id}:tidy`)();
        return Promise.resolve({ ok: true });
      }}
      startMemoryToDocs={(input) => {
        probe(`${id}:docs:${input.entries.map((entry) => entry.id).join(",")}`)();
        return Promise.resolve({ ok: true });
      }}
      titleMaxLength={120}
      bodyMaxLength={2000}
    />
  );
}

export function MemorySectionFixture() {
  useUIStore.setState({ agentMemoryViewedAt: { [`project:${MEMORY_PROJECT}`]: MEMORY_VIEWED_AT, global: MEMORY_VIEWED_AT } });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {memorySectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <MemoryFrame state={state} />
        </View>
      ))}
      <Toaster />
    </View>
  );
}
