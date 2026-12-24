import { signal, Text, View } from "nsh";

import type { FileEntry } from "@/components/views/diffView/types";

import { StackedDiffWindow } from "../../src/ui/stacked-diff-window";
import type { StackedEntryHandles } from "../../src/ui/stacked-diff-window";
import { stackedDiffWindowStates } from "../../src/ui/stacked-diff-window.states";
import type { StackedDiffWindowState } from "../../src/ui/stacked-diff-window.states";
import { probe } from "../probe";

function Case(props: { state: StackedDiffWindowState }) {
  const { id, files, windowed } = props.state;
  const expanded = signal<ReadonlySet<string>>(new Set(props.state.expanded));
  const pinned: ReadonlySet<string> = new Set(props.state.pinned);
  const near: ReadonlySet<string> = new Set(props.state.near ?? []);
  const registered = probe(`${id}-register`);

  const renderEntry = (file: FileEntry, handles: StackedEntryHandles) => (
    <View
      ref={handles.headerRef}
      testID={`${id}-entry-${files.findIndex(({ path }) => path === file.path)}`}
      focusable
      class="h-9 w-full flex-row items-center px-3"
    >
      <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] text-foreground">{file.path}</Text>
    </View>
  );

  return (
    <View testID={`${id}-frame`} style={{ width: props.state.width, direction: props.state.direction }}>
      <StackedDiffWindow
        testID={id}
        files={files}
        windowed={windowed}
        expandedFiles={expanded()}
        pinnedFiles={pinned}
        nearFiles={props.state.near ? near : undefined}
        registerPlaceholder={(_path, node) => { if (node) registered(); }}
        onActivate={(path, open) => {
          probe(`${id}-activate:${path}:${open ? "open" : "close"}`)();
          const next = new Set(expanded());
          if (open) next.add(path);
          else next.delete(path);
          expanded.set(next);
        }}
        onLiveChange={(path, isLive) => {
          probe(`${id}-live:${path}:${isLive ? "live" : "idle"}`)();
        }}
        renderEntry={renderEntry}
      />
    </View>
  );
}

export function StackedDiffWindowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {stackedDiffWindowStates.map((state) => <Case state={state} />)}
    </View>
  );
}
