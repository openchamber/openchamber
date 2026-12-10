import { signal, View } from "nsh";
import type { EditorRef } from "nsh/base";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { editorSource, searchLabels } from "../../src/ui/code-mirror-editor/editor.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

export function CodeMirrorEditorFixture() {
  const value = signal(editorSource);
  const readonly = signal(false);
  const detached = signal(false);
  let view: EditorRef | undefined;
  return <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: 480, height: 192 }}>
    <View class="flex-row">
      <Button size="xs" label="Read only" pressed={readonly()} onPress={() => readonly.set(!readonly())} />
      <Button size="xs" label="Detach" pressed={detached()} onPress={() => detached.set(!detached())} />
      <Button size="xs" label="Insert" onPress={() => { view?.focus(); view?.run("moveDocumentEnd"); view?.insert("!"); }} />
    </View>
    <CodeMirrorEditor value={value()} onChange={next => { value.set(next); probe(`value:${next.length}`)(); }}
      testID="editor" label="Source" labels={searchLabels} readOnly={readonly()} detached={detached()}
      onViewReady={node => { view = node; probe("ready")(); }} onViewDestroy={probe("destroy")} />
  </View>;
}
