import { mount, signal, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { Button } from "../../src/ui/button";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";

function EditorFindApp() {
  const value = signal("const cat = 1;\nconst dog = Cat;\nreturn cats;\n");
  const readOnly = signal(false);
  const compact = signal(false);
  const selections = signal("0");
  let view: EditorRef | undefined;
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button label="Focus editor" onPress={() => view?.focus()} />
        <Button label="Read only" onPress={() => readOnly.set(!readOnly())} />
        <Button label="Phone" onPress={() => compact.set(!compact())} />
        <Button label="Select dog" onPress={() => { view?.focus(); view?.setSelections([{ anchor: { line: 1, column: 6 }, head: { line: 1, column: 9 } }]); }} />
      </View>
      <Text testID="value">{value()}</Text>
      <Text testID="selections">{selections()}</Text>
      <CodeMirrorEditor value={value()} onChange={value.set} testID="editor" label="Source" readOnly={readOnly()} compactSearch={compact()}
        onViewReady={(ref) => { view = ref; }} onSelectionChange={(event) => selections.set(`selected ${event.selections.length}`)} />
    </View>
  );
}

mount(EditorFindApp);
