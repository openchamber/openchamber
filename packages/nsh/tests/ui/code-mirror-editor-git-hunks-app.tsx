import { mount, signal, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { useUIStore } from "@/stores/useUIStore";

import { Button } from "../../src/ui/button";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { createFileGitGutter } from "../../src/ui/code-mirror-editor/file-editor-support";

const BASELINE = "one\ntwo\nthree\nfour\nfive\nsix\n";

function EditorGitHunksApp() {
  const value = signal("one\nTWO\nthree\nfive\nsix\nseven\n");
  const readOnly = signal(false);
  const status = signal("M1");
  const path = signal("/repo/numbers.txt");
  let view: EditorRef | undefined;
  const diff = { original: BASELINE, modified: "", path: "numbers.txt" };
  const git = { getGitFileDiff: async (_directory: string, { path: file }: { path: string }) => (file === "numbers.txt" ? diff : { ...diff, original: "other\n" }) };
  const gutter = createFileGitGutter({
    path, text: value, projectDirectory: () => "/repo", gitDirectory: () => "/repo", gitStatusKey: status, isNewInGit: () => false, git: () => git,
    colors: () => ({ added: "#00ff00", modified: "#0000ff", deleted: "#ff0000" }),
  });
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button label="Focus editor" onPress={() => view?.focus()} />
        <Button label="Read only" onPress={() => readOnly.set(!readOnly())} />
        <Button label="Inter font" onPress={() => useUIStore.setState({ uiFont: "inter" })} />
        <Button label="New status" onPress={() => status.set("M2")} />
        <Button label="Other file" onPress={() => path.set("/repo/other.txt")} />
        <Button label="Type above" onPress={() => view?.edit([{ range: { start: { line: 0, column: 0 }, end: { line: 0, column: 0 } }, text: "zero\n" }])} />
        <Button label="Edited line" onPress={() => gutter.hunks.toggleAt(1)} />
        <Button label="Deleted line" onPress={() => gutter.hunks.toggleAt(2)} />
        <Button label="Added line" onPress={() => gutter.hunks.toggleAt(5)} />
        <Button label="Plain line" onPress={() => gutter.hunks.toggleAt(0)} />
      </View>
      <Text testID="value">{value()}</Text>
      <Text testID="marks">{`marks ${gutter.decorations()?.length ?? 0}`}</Text>
      <Text testID="place">{((open) => open ? `${open.kind} after ${open.afterLine}` : "closed")(gutter.hunks.open())}</Text>
      <CodeMirrorEditor value={value()} onChange={value.set} testID="editor" label="Source" readOnly={readOnly()} fileChangeGutter
        decorations={gutter.decorations()} gitHunks={gutter.hunks} onViewReady={(ref) => { view = ref; }} />
    </View>
  );
}

mount(EditorGitHunksApp);
