import { useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { Button } from "@/components/ui/button";
import { CodeMirrorEditor } from "@/components/ui/CodeMirrorEditor";
import { editorSource } from "../../../src/ui/code-mirror-editor/editor.states";

export function CodeMirrorEditorFixture() {
  const [value, setValue] = useState(editorSource);
  const [readOnly, setReadOnly] = useState(false);
  const [detached, setDetached] = useState(false);
  const view = useRef<EditorView | null>(null);
  return <div className="flex flex-col" style={{ width: 480, height: 192 }}>
    <div className="flex">
      <Button size="xs" aria-pressed={readOnly} onClick={() => setReadOnly(!readOnly)}>Read only</Button>
      <Button size="xs" aria-pressed={detached} onClick={() => setDetached(!detached)}>Detach</Button>
      <Button size="xs" onClick={() => {
        const editor = view.current;
        if (editor && !editor.state.readOnly) editor.dispatch({ changes: { from: editor.state.doc.length, insert: "!" } });
      }}>Insert</Button>
    </div>
    <div data-testid="editor" className="min-h-0 flex-1">
      <CodeMirrorEditor value={value} onChange={setValue} readOnly={readOnly} detached={detached} onViewReady={node => { view.current = node; }} />
    </div>
  </div>;
}
