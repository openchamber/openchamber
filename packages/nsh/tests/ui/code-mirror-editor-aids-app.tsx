import { mount, signal, Text, View } from "nsh";
import type { EditorRef } from "nsh/base";

import { Button } from "../../src/ui/button";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { createStickyScopes } from "../../src/ui/code-mirror-editor/sticky-scopes";

const rows = (indent: string, name: string) => Array.from({ length: 40 }, (_, index) => `${indent}const ${name}${index} = ${index};`);
const SOURCE = ["class Kennel {", "  open() {", ...rows("    ", "dog"), "  }", "}", ...rows("", "cat"), ""].join("\n");

function EditorAidsApp() {
  const value = signal(SOURCE);
  const path = signal<string | null>("/repo/kennel.ts");
  let view: EditorRef | undefined;
  const scopes = createStickyScopes({ path, text: value });
  return (
    <View class="flex-1">
      <View class="flex-row gap-2">
        <Button label="Into the method" onPress={() => view?.setScrollOffset({ x: 0, y: 400 })} />
        <Button label="Past the class" onPress={() => view?.setScrollOffset({ x: 0, y: 1200 })} />
        <Button label="To the top" onPress={() => view?.setScrollOffset({ x: 0, y: 0 })} />
        <Button label="Rename the class" onPress={() => value.set(value().replace("class Kennel", "class Shelter"))} />
        <Button label="Phone" onPress={() => path.set(null)} />
      </View>
      <Text testID="scopes">{(scopes() ?? []).map(({ startLine, endLine }) => `${startLine}-${endLine}`).join(" ") || "none"}</Text>
      <CodeMirrorEditor value={value()} onChange={value.set} testID="editor" label="Source" highlightOccurrences stickyScopes={scopes()}
        onViewReady={(ref) => { view = ref; }} />
    </View>
  );
}

mount(EditorAidsApp);
