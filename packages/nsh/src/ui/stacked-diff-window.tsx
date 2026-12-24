import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { Bounds, JSX, ViewRef } from "nsh";

import { STACKED_DIFF_WINDOW_THRESHOLD } from "@/components/views/diffView/stackedDiffWindowThreshold";
import type { FileEntry } from "@/components/views/diffView/types";

import { liveProps } from "./live-props";

export { STACKED_DIFF_WINDOW_THRESHOLD };

export type StackedEntryHandles = {
  retentionRef: (keep: boolean | null) => void;
  headerRef: (node: ViewRef | null) => void;
};

export type StackedDiffWindowProps = {
  files: FileEntry[];
  windowed: boolean;
  expandedFiles: ReadonlySet<string>;
  pinnedFiles: ReadonlySet<string>;
  registerPlaceholder: (path: string, node: ViewRef | null) => void;
  onActivate: (path: string, expanded: boolean) => void;
  onLiveChange?: (path: string, live: boolean) => void;
  renderEntry: (file: FileEntry, handles: StackedEntryHandles) => JSX.Element;
  nearFiles?: ReadonlySet<string>;
  onRowLayout?: (path: string, bounds: Bounds | null) => void;
  onRowFocus?: (path: string, focused: boolean) => void;
  testID?: string;
};

type StackedDiffRowProps = {
  file: FileEntry;
  windowed: boolean;
  expanded: boolean;
  keepMounted: boolean;
  near: boolean;
  registerPlaceholder: StackedDiffWindowProps["registerPlaceholder"];
  onActivate: StackedDiffWindowProps["onActivate"];
  onLiveChange?: StackedDiffWindowProps["onLiveChange"];
  renderEntry: StackedDiffWindowProps["renderEntry"];
  onRowLayout?: StackedDiffWindowProps["onRowLayout"];
  onRowFocus?: StackedDiffWindowProps["onRowFocus"];
  testID?: string;
};

const EMPTY: ReadonlySet<string> = new Set();

export function StackedDiffWindow(props: StackedDiffWindowProps) {
  return (
    <Each of={props.files} key={(file) => JSON.stringify([file.path, file.previousPath])}>
      {(file, index) => (
        <StackedDiffRow
          testID={props.testID ? `${props.testID}-row-${index()}` : undefined}
          file={file()}
          windowed={props.windowed}
          expanded={props.expandedFiles.has(file().path)}
          keepMounted={props.pinnedFiles.has(file().path)}
          near={(props.nearFiles ?? EMPTY).has(file().path)}
          registerPlaceholder={props.registerPlaceholder}
          onActivate={props.onActivate}
          onLiveChange={props.onLiveChange}
          onRowLayout={props.onRowLayout}
          onRowFocus={props.onRowFocus}
          renderEntry={props.renderEntry}
        />
      )}
    </Each>
  );
}

function StackedDiffRow(props: StackedDiffRowProps) {
  const focused = signal(false);
  const keepEntry = signal(false);
  const file = liveProps(() => props.file);
  let requestedFocus = false;
  let placeholder: ViewRef | null = null;
  let registered: string | null = null;

  const handles: StackedEntryHandles = {
    retentionRef: (keep) => {
      if (keep !== null) keepEntry.set(keep);
    },
    headerRef: (node) => {
      if (node && requestedFocus) queueMicrotask(() => node.focus());
    },
  };

  const live = computed(() => !props.windowed || focused() || props.near || props.keepMounted || keepEntry());

  const livePath = computed(() => props.windowed && live() ? props.file.path : null);
  effect(() => {
    const path = livePath();
    if (path === null) return undefined;
    untracked(() => props.onLiveChange?.(path, true));
    return () => untracked(() => props.onLiveChange?.(path, false));
  });

  cleanup(() => {
    if (registered === null) return;
    props.registerPlaceholder(registered, null);
    props.onRowLayout?.(registered, null);
    if (untracked(focused)) props.onRowFocus?.(registered, false);
  });

  const setRow = (node: ViewRef) => {
    registered = props.file.path;
    props.registerPlaceholder(props.file.path, node);
  };

  const activate = () => {
    props.onActivate(props.file.path, !props.expanded);
    placeholder?.focus();
  };

  return (
    <View
      ref={setRow}
      testID={props.testID}
      class="w-full"
      onLayout={(event) => props.onRowLayout?.(props.file.path, event.bounds)}
      onFocusIn={() => {
        requestedFocus = !untracked(live);
        focused.set(true);
        props.onRowFocus?.(props.file.path, true);
      }}
      onFocusOut={() => {
        if (requestedFocus) return;
        focused.set(false);
        props.onRowFocus?.(props.file.path, false);
      }}
    >
      {() => live() ? untracked(() => props.renderEntry)(file, handles) : (
        <>
          <View
            ref={(node: ViewRef) => { placeholder = node; }}
            testID={props.testID ? `${props.testID}-placeholder` : undefined}
            role="button"
            focusable
            accessibilityLabel={props.file.path}
            accessibilityState={{ expanded: props.expanded }}
            class="h-9 w-full justify-center px-3 pointer-coarse:min-h-11"
            onPress={activate}
          >
            <Text
              class="w-full truncate text-[13.5px] leading-[20px] text-muted-foreground"
              style={{ writingDirection: "auto", textAlign: "start" }}
            >
              {props.file.path}
            </Text>
          </View>
          {props.expanded ? <View testID={props.testID ? `${props.testID}-spacer` : undefined} class="h-40" /> : null}
        </>
      )}
    </View>
  );
}
