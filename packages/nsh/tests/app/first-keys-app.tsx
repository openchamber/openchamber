import "../../src/host/install";

import { host, mount, signal, Text, View, WebView } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Input } from "nsh/base";

import { createChatDraftIdentity, writeChatDraft } from "@/lib/chatDraftPersistence";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";

import { fixtureCatalog } from "../../harness/model-catalog";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { GlobalShortcuts } from "../../src/app/shell/global-shortcuts";
import { SessionAuthGate } from "../../src/ui/session-auth-gate";
import { chatTextSelection, chatTextTookFocus, scrollBarPressed, FirstKeys, giveFirstKeys, RestOfWindow } from "../../src/desktop/first-keys";
import { StartupScreen } from "../../src/desktop/startup-screen";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { select } from "../../src/state/bind";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { ColumnResizeHandle } from "../../src/ui/column-resize-handle";
import { edgePress } from "../../src/ui/edge-press";
import { ResizableSidebarColumn } from "../../src/ui/resizable-sidebar-column";
import { TerminalViewport } from "../../src/ui/terminal-viewport";
import { terminalFixtureTheme } from "../../src/ui/terminal-viewport.states";
import { modelControlsSeed } from "../../src/ui/model-controls.states";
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
if (host.params.saved) writeChatDraft(createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION), String(host.params.saved), []);

const Palette = () => {
  const open = select(useUIStore, (ui) => ui.isCommandPaletteOpen);
  const timeline = select(useUIStore, (ui) => ui.isTimelineDialogOpen);
  return <Text>{`palette:${open()} timeline:${timeline()}`}</Text>;
};

let lock = () => {};
const locking = new Promise<void>((resolve) => { lock = resolve; });
host.on("lock", () => lock());
const auth = {
  checkStatus: async () => { await locking; return { kind: "locked" as const, tunnelLocked: host.params.tunnel === "1" }; },
  homeReady: () => true,
  submitPassword: async () => ({ kind: "authenticated" as const }),
};
const Gate = (props: { children?: JSX.Element }) => host.params.gate === "1" ? <SessionAuthGate auth={host.params.unchecked === "1" ? undefined : auth} testID="gate">{props.children}</SessionAuthGate> : <>{props.children}</>;

const shell = signal(false);
const composer = signal(false);
const session = signal(host.params.late === "1" ? null : SESSION);
host.on("session", () => session.set(SESSION));
host.on("shell", () => shell.set(true));
host.on("composer", () => composer.set(true));

const sink = signal("");
host.on("sink", () => giveFirstKeys((text, removed) => {
  sink.update((kept) => `${kept.slice(0, kept.length - removed.length)}${text}`);
  return true;
}));

const shellInput = signal("");
const Terminal = () => (
  <View class="h-40 w-96">
    <TerminalViewport testID="terminal" sessionKey="one" chunks={[]} onInput={(data) => shellInput.update((sent) => sent + data)} onResize={() => undefined}
      theme={terminalFixtureTheme("#000000", "#ffffff", "#ffffff", "#333333")} monoFont="ibm-plex-mono" fontFamily="IBM Plex Mono" fontSize={14} />
    <Text>{`shell:${shellInput()}`}</Text>
  </View>
);

const FocusArea = (props: { testID: string; onFocusChange?: (has: boolean) => void }) => (
  <View testID={props.testID} focusable class="h-8 w-40" onFocus={() => props.onFocusChange?.(true)} onBlur={() => props.onFocusChange?.(false)} />
);

let other: ViewRef | undefined;
host.on("other", () => other?.focus());

host.on("select", () => chatTextSelection("word"));
const chatFocused = signal(false);

const edgeWidth = signal(160);
const Edges = () => (
  <View class="h-8 w-[480px] flex-row">
    <View testID="edge" {...edgePress} class="h-8 w-40" onPanStart={() => undefined} />
    <ResizableSidebarColumn width={edgeWidth()} onWidthChange={edgeWidth.set} clamp={(width) => width} defaultWidth={160} minWidth={100} minContentWidth={0} label="Column" gripTestID="tab-stop-edge" class="h-8" />
    <View class="relative h-8 w-40"><ColumnResizeHandle tabStop testID="column-edge" label="Tree" width={edgeWidth()} onResize={edgeWidth.set} onResizeEnd={edgeWidth.set} onReset={() => undefined} /></View>
  </View>
);

const presses = signal(0);
const Content = () => (
  <View testID="window" class="flex-1 bg-background">
    <View testID="button" role="button" class="h-8 w-40" onPress={() => presses.update((count) => count + 1)}><Text>{`presses:${presses()}`}</Text></View>
    <View testID="plain" class="h-8 w-40" />
    <WebView testID="page" html="" class="h-8 w-40" />
    <View testID="scroll-bar" class="h-8 w-40" onPressDown={scrollBarPressed} />
    <Input ref={(node: ViewRef) => { other = node; }} testID="other" class="h-8 w-40" />
    <FocusArea testID="chat-text" onFocusChange={(has) => { chatFocused.set(has); chatTextTookFocus(has, true); }} />
    <FocusArea testID="read-only-chat-text" onFocusChange={(has) => chatTextTookFocus(has, false)} />
    <Text>{`chat focused:${chatFocused()}`}</Text>
    <FocusArea testID="resize-handle" />
    <Edges />
    <Text>{`sink:${sink()}`}</Text>
    {shell() ? <Gate><View class="flex-1">
      <ShortcutBridge />
      <GlobalShortcuts />
      <Text>Shell</Text>
      <Palette />
      {host.params.search === "1" && <Input testID="search" autoFocus class="h-8 w-40" />}
      {host.params.terminal === "1" && <Terminal />}
      {composer() && <ComposerHost sessionId={session()} directory={DIRECTORY} draft={false} testID="composer-host" />}
    </View></Gate> : <StartupScreen failure="" onRestart={() => undefined} />}
  </View>
);

mount(() => <View class="flex-1"><FirstKeys /><RestOfWindow>{() => <Content />}</RestOfWindow></View>);
