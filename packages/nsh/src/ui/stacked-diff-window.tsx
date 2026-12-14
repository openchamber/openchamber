import { cleanup, computed, effect, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { FileEntry } from "@/components/views/diffView/types";

export const STACKED_DIFF_WINDOW_THRESHOLD = 1000;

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
  testID?: string;
};

const EMPTY: ReadonlySet<string> = new Set();

export function StackedDiffWindow(props: StackedDiffWindowProps) {
  return (
    <Each of={props.files} key={(file) => file.path}>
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
          renderEntry={props.renderEntry}
        />
      )}
    </Each>
  );
}

function StackedDiffRow(props: StackedDiffRowProps) {
  const focused = signal(false);
  const keepEntry = signal(false);
  let requestedFocus = false;
  let placeholder: ViewRef | null = null;
  let registered: string | null = null;

  const handles: StackedEntryHandles = {
    retentionRef: (keep) => {
      if (keep !== null) keepEntry.set(keep);
    },
    headerRef: (node) => {
      if (!node || !requestedFocus) return;
      requestedFocus = false;
      node.focus();
    },
  };

  const live = computed(() => !props.windowed || focused() || props.near || props.keepMounted || keepEntry());

  effect(() => {
    const report = props.onLiveChange;
    if (!props.windowed || !live() || !report) return undefined;
    report(props.file.path, true);
    return () => report(props.file.path, false);
  });

  cleanup(() => {
    if (registered !== null) props.registerPlaceholder(registered, null);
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
      onFocusIn={() => focused.set(true)}
      onFocusOut={() => focused.set(false)}
    >
      {() => live() ? props.renderEntry(props.file, handles) : (
        <>
          <View
            ref={(node: ViewRef) => { placeholder = node; }}
            testID={props.testID ? `${props.testID}-placeholder` : undefined}
            role="button"
            focusable
            accessibilityLabel={props.file.path}
            accessibilityState={{ expanded: props.expanded }}
            class="h-9 w-full justify-center px-3 pointer-coarse:min-h-11"
            onFocus={() => { requestedFocus = true; }}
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
