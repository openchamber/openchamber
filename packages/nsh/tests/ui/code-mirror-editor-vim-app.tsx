import "../../src/host/install";
import { mount, signal, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { Button } from "../../src/ui/button";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { createFileGitGutter } from "../../src/ui/code-mirror-editor/file-editor-support";

const START = "one two\nthree (four) \"five\"\nsix seven\neight\n";

const git = { getGitFileDiff: async () => ({ original: START.replace("six", "6"), modified: "", path: "a.ts" }) };

function EditorVimApp() {
  const value = signal(START);
  const vim = signal(true);
  const readOnly = signal(false);
  const mappings = signal("");
  const caret = signal("");
  const shown = signal(0);
  let view: EditorRef | undefined;
  const gutter = createFileGitGutter({
    path: () => "/repo/a.ts", text: value, projectDirectory: () => "/repo", gitDirectory: () => "/repo", gitStatusKey: () => "M", isNewInGit: () => false, git: () => git,
    colors: () => ({ added: "#00ff00", modified: "#0000ff", deleted: "#ff0000" }),
  });
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button label="Focus" onPress={() => view?.focus()} />
        <Button label="Vim" onPress={() => vim.set(!vim())} />
        <Button label="Read only" onPress={() => readOnly.set(!readOnly())} />
        <Button label="Map jk" onPress={() => mappings.set("inoremap jk <Esc>\nnnoremap Q dd")} />
        <Button label="Map Q" onPress={() => mappings.set("nnoremap Q x")} />
        <Button label="Select one" onPress={() => view?.setSelections([{ anchor: { line: 0, column: 0 }, head: { line: 0, column: 3 } }])} />
        <Button label="Reload" onPress={() => value.set("fresh text\nsecond\n")} />
        <Button label="Open change" onPress={() => gutter.hunks.toggleAt(2)} />
        <Button label="Red" onPress={() => value.set("🔴 one\n")} />
        <Button label="Green" onPress={() => value.set("🟢 one\n")} />
        <Button label="Prince" onPress={() => value.set("🤴 one\n")} />
        <Button label="Remove" onPress={() => shown.set(1)} />
      </View>
      <Text testID="value">{JSON.stringify(value())}</Text>
      <Text testID="caret">{caret()}</Text>
      <Text testID="change">{gutter.hunks.open() ? "change open" : "change closed"}</Text>
      {shown() === 0 ? (
        <CodeMirrorEditor value={value()} onChange={value.set} testID="editor" label="Source" path="/repo/a.ts" autoClose readOnly={readOnly()}
          vimMode={vim()} vimMappings={mappings()} gitHunks={gutter.hunks} onViewReady={(ref) => { view = ref; }}
          onSelectionChange={({ selections }) => {
            const last = selections.at(-1);
            if (last) caret.set(`${selections.length} ${last.anchor.line}:${last.anchor.column}-${last.head.line}:${last.head.column}`);
          }} />
      ) : null}
    </View>
  );
}

mount(EditorVimApp);
