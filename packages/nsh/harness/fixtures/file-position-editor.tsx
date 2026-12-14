import { signal, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { searchLabels } from "../../src/ui/code-mirror-editor/editor.states";
import { FilePositionEditor } from "../../src/ui/file-position-editor";
import {
  baseEditorId, editorFrameHeight, filePositionEditorActions, filePositionEditorStates,
  shortSource, targetAnchor, targetHead, targetLine, targetScroll,
} from "../../src/ui/file-position-editor.states";
import { probe } from "../probe";

type State = (typeof filePositionEditorStates)[number];

function EditorState({ state }: { state: State }) {
  const isBase = state.id === baseEditorId;
  const value = signal(state.value);
  const shown = signal(true);
  let editor: EditorRef | undefined;

  const actions = [
    () => {
      editor?.focus();
      editor?.setSelections([{
        anchor: { line: targetLine, column: targetAnchor },
        head: { line: targetLine, column: targetHead },
      }]);
      editor?.setScrollOffset({ x: 0, y: targetScroll });
    },
    () => shown.set(false),
    () => shown.set(true),
    () => {
      value.set(shortSource);
      shown.set(true);
    },
  ];

  return <View style={{ width: state.width, direction: state.direction }}>
    {isBase ? <View class="flex-row gap-2">
      {filePositionEditorActions.map(({ id, key }, index) => (
        <Button testID={id} size="xs" label={t(key)}
          disabled={index < 2 ? !shown() || (index === 0 && value() === shortSource) : shown()} onPress={() => {
          probe(id)();
          actions[index]();
        }} />
      ))}
    </View> : null}
    <View testID={`${state.id}-frame`} class="bg-background" style={{ height: editorFrameHeight, direction: "ltr" }}>
      {shown() ? <FilePositionEditor
        testID={state.id}
        positionKey={state.id}
        value={value()}
        readOnly={state.readOnly}
        detached={state.detached}
        highlightLines={state.highlightLines}
        enableSearch={state.enableSearch}
        searchOpen={state.searchOpen}
        labels={searchLabels}
        onChange={next => {
          value.set(next);
          probe(`${state.id}:change:${next}`)();
        }}
        onSearchOpenChange={open => probe(`${state.id}:search:${open}`)()}
        onViewReady={view => {
          editor = view;
          probe(`${state.id}:ready`)();
          if (!state.detached) {
            void view.value().then(text => {
              if (editor !== view) return;
              for (const line of text.split("\n")) probe(`${state.id}:line:${line}`)();
            });
          }
          if (!isBase) return;
          void Promise.all([view.selections(), view.scrollOffset()]).then(([selections, scroll]) => {
            if (editor !== view) return;
            const primary = selections.at(-1);
            if (!primary) return;
            const { anchor, head } = primary;
            probe(`${state.id}:position:${anchor.line}:${anchor.column}:${head.line}:${head.column}:${Math.round(scroll.y)}`)();
          });
        }}
        onViewDestroy={() => {
          editor = undefined;
          probe(`${state.id}:destroy`)();
        }}
      /> : null}
    </View>
  </View>;
}

export function FilePositionEditorFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="gap-3">{filePositionEditorStates.slice(0, 5).map(state => <EditorState state={state} />)}</View>
      <View class="gap-3">{filePositionEditorStates.slice(5).map(state => <EditorState state={state} />)}</View>
    </View>
  );
}
