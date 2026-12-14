import { effect, untracked } from "nsh";
import type { EditorPosition, EditorRef } from "nsh/base";

import { CodeMirrorEditor } from "./code-mirror-editor/code-mirror-editor";

type EditorProps = Parameters<typeof CodeMirrorEditor>[0];
type FilePositionEditorProps = Omit<EditorProps, "class" | "label"> & {
  positionKey: string;
  className?: string;
  label?: string;
};

type FilePosition = {
  anchor: number;
  head: number;
  scroll: Awaited<ReturnType<EditorRef["scrollOffset"]>>;
};

const positions = new Map<string, Promise<FilePosition | undefined>>();
const MAX_FILE_EDITOR_POSITIONS = 100;

function offsetAt(value: string, position: EditorPosition): number {
  let start = 0;
  for (let line = 0; line < position.line; line++) {
    const end = value.indexOf("\n", start);
    if (end === -1) return value.length;
    start = end + 1;
  }
  return start + position.column;
}

function remember(key: string, view: EditorRef) {
  const previous = positions.get(key);
  const pending = Promise.all([view.value(), view.selections(), view.scrollOffset()]).then(
    ([value, selections, scroll]) => {
      const primary = selections.at(-1);
      return {
        anchor: primary ? offsetAt(value, primary.anchor) : 0,
        head: primary ? offsetAt(value, primary.head) : 0,
        scroll,
      };
    },
    () => previous,
  );
  positions.delete(key);
  positions.set(key, pending);
  if (positions.size > MAX_FILE_EDITOR_POSITIONS) {
    const oldest = positions.keys().next().value;
    if (oldest !== undefined) positions.delete(oldest);
  }
}

export function FilePositionEditor(props: FilePositionEditorProps) {
  let view: EditorRef | undefined;
  let restorePending = false;
  let activeKey: string | undefined = untracked(() => props.positionKey);

  const save = (key: string) => {
    if (view && !restorePending) remember(key, view);
  };
  effect(() => {
    const key = props.positionKey;
    activeKey = key;
    return () => {
      if (activeKey !== key) return;
      save(key);
      activeKey = undefined;
    };
  });

  const ready = (editor: EditorRef) => {
    view = editor;
    const key = untracked(() => props.positionKey);
    const saved = positions.get(key);
    const notify = () => {
      if (view !== editor) return;
      restorePending = false;
      props.onViewReady?.(editor);
    };
    if (!saved) {
      notify();
      return;
    }

    restorePending = true;
    void saved.then(async position => {
      if (!position || view !== editor || props.positionKey !== key) return;
      const [anchor, head] = await Promise.all([
        editor.offsetToPosition(position.anchor),
        editor.offsetToPosition(position.head),
      ]);
      if (view !== editor || props.positionKey !== key) return;
      editor.setSelections([{ anchor, head }]);
      editor.setScrollOffset(position.scroll);
    }).then(notify, notify);
  };

  return <CodeMirrorEditor
    {...props}
    class={props.className}
    label={props.label ?? ""}
    enableSearch={props.enableSearch ?? false}
    onViewReady={ready}
    onViewDestroy={() => {
      if (activeKey !== undefined) save(activeKey);
      activeKey = undefined;
      view = undefined;
      props.onViewDestroy?.();
    }}
  />;
}
