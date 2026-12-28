import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { ColumnResizeHandleFixture } from "../../harness/fixtures/column-resize-handle";
import { ContextPanelFixture } from "../../harness/fixtures/context-panel";
import { diffViewVariants } from "../../harness/fixtures/diff-view";
import { EditorTreeColumnFixture } from "../../harness/fixtures/editor-tree-column";
import { ResizableSidebarColumnFixture } from "../../harness/fixtures/resizable-sidebar-column";
import { SidebarFixture } from "../../harness/fixtures/sidebar";
import { SourceBoardViewFixture } from "../../harness/fixtures/source-board-view";
import { TextareaFixture } from "../../harness/fixtures/textarea";
import { VSCodeLayoutFixture } from "../../harness/fixtures/vs-code-layout";
import { WalkthroughViewFixture } from "../../harness/fixtures/walkthrough-view";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { Composer } from "../../src/ui/composer/Composer";
import { TerminalViewport } from "../../src/ui/terminal-viewport";
import { terminalFixtureTheme } from "../../src/ui/terminal-viewport.states";
import { bridgeI18n } from "../../src/state/i18n-bridge";

const units = new Map([
  ["column-resize-handle", ColumnResizeHandleFixture],
  ["context-panel", ContextPanelFixture],
  ["editor-tree-column", EditorTreeColumnFixture],
  ["resizable-sidebar-column", ResizableSidebarColumnFixture],
  ["sidebar", SidebarFixture],
  ["source-board-view", SourceBoardViewFixture],
  ["textarea", TextareaFixture],
  ["vs-code-layout", VSCodeLayoutFixture],
  ["walkthrough-view", WalkthroughViewFixture],
  ...diffViewVariants,
]);

function Holder() {
  const typed = signal("");
  const code = signal("");
  switch (host.params.holder) {
    case "message": return <Composer testID="message" />;
    case "editor": return <View class="h-24"><CodeMirrorEditor testID="editor" label="Source" value={code()} onChange={code.set} /><Text>{`code ${code()}`}</Text></View>;
    case "terminal": return (
      <View class="h-60 w-[500px]">
        <TerminalViewport testID="terminal" sessionKey="one" chunks={[]} onInput={(data) => typed.update((before) => before + data)} onResize={() => undefined}
          theme={terminalFixtureTheme("#000000", "#ffffff", "#ffffff", "#333333")} monoFont="ibm-plex-mono" fontFamily="IBM Plex Mono" fontSize={14} />
        <Text>{`terminal ${typed()}`}</Text>
      </View>
    );
    default: return <Input testID="field" class="h-8" />;
  }
}

function App() {
  const Unit = units.get(String(host.params.unit));
  return (
    <View testID="window" class="flex-1" onPressDown={() => undefined} onPress={() => undefined}>
      <View focusable class="flex-1">
        <Holder />
        {Unit ? <Unit /> : null}
      </View>
    </View>
  );
}

bridgeI18n();
mount(App);
