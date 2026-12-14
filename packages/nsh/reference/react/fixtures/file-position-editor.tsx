import { useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { Button } from "@/components/ui/button";
import { FilePositionEditor } from "@/components/views/files/view/FilePositionEditor";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  baseEditorId, editorFrameHeight, filePositionEditorActions, filePositionEditorStates,
  shortSource, targetAnchor, targetHead, targetLine, targetScroll,
} from "../../../src/ui/file-position-editor.states";
import { Tagger } from "./tag";

type State = (typeof filePositionEditorStates)[number];

function tagEditorParts(root: HTMLElement) {
  for (const { id } of filePositionEditorStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const editor = frame?.querySelector(".cm-content");
    editor?.setAttribute("data-testid", id);
    editor?.querySelectorAll(".cm-line").forEach((line, index) => {
      line.setAttribute("data-testid", `${id}-line-${index + 1}`);
    });
    frame?.querySelectorAll(".cm-lineNumbers > .cm-gutterElement").forEach((line, index) => {
      line.setAttribute("data-testid", `${id}-gutter-${index}`);
    });
    frame?.querySelectorAll(".cm-search [name], .cm-search-message").forEach(control => {
      control.setAttribute("data-testid", `${id}-search-${control.getAttribute("name") ?? "status"}`);
    });
  }
}

function EditorState({ state }: { state: State }) {
  const { t } = useI18n();
  const isBase = state.id === baseEditorId;
  const [value, setValue] = useState(state.value);
  const [shown, setShown] = useState(true);
  const editor = useRef<EditorView | null>(null);

  const actions = [
    () => {
      const view = editor.current;
      if (!view) return;
      const line = view.state.doc.line(Math.min(targetLine + 1, view.state.doc.lines));
      view.focus();
      view.dispatch({
        selection: { anchor: Math.min(line.from + targetAnchor, line.to), head: Math.min(line.from + targetHead, line.to) },
      });
      view.scrollDOM.scrollTop = targetScroll;
    },
    () => setShown(false),
    () => setShown(true),
    () => {
      setValue(shortSource);
      setShown(true);
    },
  ];
  return <div dir={state.direction} style={{ width: state.width }}>
    {isBase ? <div className="flex gap-2">
      {filePositionEditorActions.map(({ id, key }, index) => (
        <Button key={id} data-testid={id} size="xs"
          disabled={index < 2 ? !shown || (index === 0 && value === shortSource) : shown}
          onClick={actions[index]}>{t(key)}</Button>
      ))}
    </div> : null}
    <div data-testid={`${state.id}-frame`} className="bg-background" style={{ height: editorFrameHeight }}>
      {shown ? <FilePositionEditor
        positionKey={state.id}
        value={value}
        readOnly={state.readOnly}
        detached={state.detached}
        highlightLines={state.highlightLines}
        enableSearch={state.enableSearch}
        searchOpen={state.searchOpen}
        onChange={setValue}
        onViewReady={view => { editor.current = view; }}
        onViewDestroy={() => { editor.current = null; }}
      /> : null}
    </div>
  </div>;
}

export function FilePositionEditorFixture() {
  return (
    <I18nProvider>
      <div className="flex items-start gap-3 bg-background p-4 text-foreground antialiased">
        <div className="flex flex-col gap-3">{filePositionEditorStates.slice(0, 5).map(state => <EditorState key={state.id} state={state} />)}</div>
        <div className="flex flex-col gap-3">{filePositionEditorStates.slice(5).map(state => <EditorState key={state.id} state={state} />)}</div>
      </div>
      <Tagger apply={tagEditorParts} />
    </I18nProvider>
  );
}
