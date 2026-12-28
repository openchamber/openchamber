import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";
import { Window } from "nsh/desktop";

import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGuestsStore } from "@/lib/guests/store";

import { fixtureCatalog } from "../../harness/model-catalog";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { GlobalShortcuts } from "../../src/app/shell/global-shortcuts";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { select } from "../../src/state/bind";
import { CodeMirrorEditor } from "../../src/ui/code-mirror-editor/code-mirror-editor";
import { GuestSurfacePane } from "../../src/ui/guest-surface-pane";
import { GUEST_SURFACE_FRAME, guestSurfacePaneGuests } from "../../src/ui/guest-surface-pane.states";
import { KeepAliveVisible } from "../../src/ui/keep-alive/keep-alive";
import { LargeTextPasteChoice } from "../../src/ui/large-text-paste-choice";
import { modelControlsSeed } from "../../src/ui/model-controls.states";
import { NoteEditor } from "../../src/ui/note-editor";
import { Select } from "../../src/ui/select";
import { TableArtifact } from "../../src/ui/table-artifact";
import { tablePrices } from "../../src/ui/table-artifact.states";
import { TimePill } from "../../src/ui/date-time/date-time";
import { TerminalViewport } from "../../src/ui/terminal-viewport";
import { terminalFixtureTheme } from "../../src/ui/terminal-viewport.states";
import { installComposerContextProviders } from "./composer-context-providers";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app";
const SESSION = "ses_first";

installComposerContextProviders();
installComposerSync(DIRECTORY, [{ id: SESSION, projectId: "p1", directory: DIRECTORY, title: "First", created: 1, updated: 1, busy: false, cost: 0, subagents: 0, additions: 0, deletions: 0 }]);
const activateCatalog = () => useConfigStore.setState({
  ...JSON.parse(JSON.stringify({ ...modelControlsSeed, providers: fixtureCatalog(modelControlsSeed.providers) })),
  activeDirectoryKey: DIRECTORY,
});
useConfigStore.setState({ activateDirectory: async () => activateCatalog() });
useDirectoryStore.getState().setDirectory(DIRECTORY, { showOverlay: false });
activateCatalog();

const table = signal(tablePrices);
const heard = signal("");
const hear = (text: string) => heard.update((all) => all + text);
let keysView: ViewRef | undefined;
const keysFocused = signal(false);
const chatShown = signal(true);
host.on("hide", () => chatShown.set(false));
host.on("show", () => chatShown.set(true));
const choice = signal(false);
host.on("choice", () => choice.set(true));
host.on("guests", () => useGuestsStore.setState({ guests: guestSurfacePaneGuests() }));

let blank: ViewRef | undefined;
host.on("focus-blank", () => blank?.focus());
const ignore = () => undefined;
let file: { focus(): void } | undefined;
host.on("focus-file", () => file?.focus());
host.on("main-window", () => Window.get("main")?.focus());
const picked = signal("apple");
const time = signal("09:30");
const FRUITS = [{ value: "apple", title: "Apple" }, { value: "pear", title: "Pear" }, { value: "peach", title: "\u043f\u0435\u0440\u0441\u0438\u043a" }];

const Beside = () => {
  if (host.params.view === "select") return <><Select testID="fruit" label="Fruit" options={FRUITS} value={picked()} onValueChange={(next) => picked.set(next)} /><Text>{`picked:${picked()}`}</Text></>;
  if (host.params.view === "period") return <><TimePill testID="time" value={time()} onChange={(next) => time.set(next)} use24Hour={false} hourAriaLabel="Hour" minuteAriaLabel="Minute" periodAriaLabel="Period" amLabel="AM" pmLabel={"\u043f\u043f"} /><Text>{`time:${time()}`}</Text></>;
  if (host.params.view === "table") return <TableArtifact testID="table" path="prices.csv" delimiter="," sizeBytes={null} content={table()} onContentChange={(next) => table.set(next)} />;
  if (host.params.view === "surface") return (
    <GuestSurfacePane testID="surface" mode="plugin:gsp-ready" guestActive connection={{ status: "open" }}
      frame={{ src: `data:${GUEST_SURFACE_FRAME.mime};base64,${GUEST_SURFACE_FRAME.base64}`, width: GUEST_SURFACE_FRAME.width, height: GUEST_SURFACE_FRAME.height, agentActive: false }}
      onInput={(events) => { for (const event of events) if (event.type === "key" && event.action === "down") hear(event.key); }} />
  );
  if (host.params.view === "terminal") return (
    <TerminalViewport testID="terminal" sessionKey="one" chunks={[]} onInput={hear} onResize={() => undefined}
      theme={terminalFixtureTheme("#000000", "#ffffff", "#ffffff", "#333333")} monoFont="ibm-plex-mono" fontFamily="IBM Plex Mono" fontSize={14} />
  );
  if (host.params.view === "keys") return <View testID="keys" ref={(node) => { keysView = node; }} onPress={() => keysView?.focus()} class="h-10 w-40" focusable onFocus={() => keysFocused.set(true)} onBlur={() => keysFocused.set(false)} onKeyDown={({ key }) => hear(key)}><Text>{`keys:${keysFocused()}`}</Text></View>;
  return null;
};

function App() {
  const palette = select(useUIStore, (ui) => ui.isCommandPaletteOpen);
  return (
    <View class="flex-1 bg-background">
      <ShortcutBridge />
      <GlobalShortcuts />
      <Text>{`palette:${palette()}`}</Text>
      <Text>{`heard:${heard()}`}</Text>
      <Text>{`cell:${table().split("\n")[1]}`}</Text>
      <View testID="blank" ref={(node) => { blank = node; }} class="h-10 w-full" focusable onPress={() => undefined} />
      <View class="h-60 w-[500px]"><Beside /></View>
      <View class="relative">
        {choice() && <LargeTextPasteChoice kind="text" testID="choice" takeFocus onChoose={() => undefined} onTypeThrough={(text) => { hear(text); choice.set(false); }} />}
        <KeepAliveVisible.Provider value={chatShown}><ComposerHost sessionId={SESSION} directory={DIRECTORY} draft={false} testID="composer-host" /></KeepAliveVisible.Provider>
      </View>
    </View>
  );
}

const PANEL_FIELDS = new Map([
  ["panel-file", () => <CodeMirrorEditor label="File" value="text" onChange={ignore} class="h-24" onViewReady={(view) => { file = view; }} />],
  ["panel-note", () => <NoteEditor testID="note" ariaLabel="Note" value="text" maxLength={100} onChange={ignore} onBlur={ignore} />],
]);
const PanelField = PANEL_FIELDS.get(String(host.params.view));

if (PanelField) mount(() => (
  <>
    <Window id="main" title="Main"><App /></Window>
    <Window id="panel" title="Panel"><View style={{ width: 300, height: 100 }}><PanelField /></View></Window>
  </>
));
else mount(App);
