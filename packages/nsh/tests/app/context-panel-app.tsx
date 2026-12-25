import "../../src/host/install";

import { cleanup, host, mount, signal, Storage, Text, View } from "nsh";
import { Application, Window } from "nsh/desktop";

import { setComposerFocusForwarder } from "@/components/chat/composer/editor/dom";
import { readLinkedReferences } from "@/components/chat/composer/linkedReferenceDrafts";
import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { keepFileDraft, useFileDraftsStore } from "@/lib/fileDrafts";
import { useInputStore } from "@/sync/input-store";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ContextPanelScreen } from "../../src/app/context-panel";
import type { ContextPanelScreenProps } from "../../src/app/context-panel";
import { AppShell } from "../../src/app/shell";
import { WorkStatusColumn } from "../../src/app/shell/work-status-column";
import { RegisterCloseTabContext } from "../../src/host/close-tab-place";
import { RegisterFileTabClose } from "../../src/app/files/tab-close";
import { useFileCloseState, useFileClosing } from "../../src/ported/components/views/files/view/useFileClosing";
import { setWorkStatusColumn, useRightSlotStore } from "../../src/ported/components/layout/rightSlot";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { useHook } from "../../src/state/hooks/use-hook";
import { Input } from "../../src/ui/input/input";
import { renderFileDiscardDialog } from "../../src/ui/render-file-discard-dialog";
import { useFileCanvasState } from "../../src/ui/use-file-canvas";
import { takeComposerContext } from "../../src/app/composer/composer-context";
import { attachReceivedPageToComposer } from "../../src/app/composer/received-page-context";
import { focusContextPanelOwner } from "../../src/host/context-panel-window";
import { getRuntimeKey, initializeRuntimeEndpoint, switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { CALLS_KEY, DIRECTORY, FILE_A, FILE_B, SESSION, TABS_KEY } from "./context-panel-keys";

const calls: string[] = [];
bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({
  directory: () => DIRECTORY,
  sessions: () => ({ entries: [] }),
  live: () => ({ loaded: true, items: [] }),
  load: async () => {},
});
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CALLS_KEY, JSON.stringify(calls));
};

// SAFETY: the panel reads only id, title and directory of a session; the rest of Session stays out of the fixture.
useGlobalSessionsStore.setState({ activeSessions: [{ id: SESSION, title: "Chat", directory: DIRECTORY, time: { created: 1, updated: 1 } }] as never, archivedSessions: [] });
useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });

const ui = useUIStore.getState();
const key = normalizeContextPanelDirectoryKey(DIRECTORY);
const restoring = host.params.restoring === "true";
if (!restoring) useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {}, contextEditorTreeVisible: true, contextEditorVisible: true });

const surface = host.params.surface ?? "git";
if (surface === "file" || surface === "file-draft" || surface === "file-canvas" || surface === "file-canvas-saving") {
  ui.openContextFile(key, FILE_A);
  ui.openContextFile(key, FILE_B);
  if (surface === "file-draft") {
    keepFileDraft(FILE_B, { draft: "unsaved text", lineEnding: "\n" });
    useFileDraftsStore.subscribe(({ pendingClose }) => {
      if (pendingClose) call(`confirm-close:${pendingClose.paths.join(",")}`);
    });
  }
} else if (surface === "two-panels") {
  useUIStore.setState({ contextSurfaceZones: { terminal: "bottom" } });
  ui.openContextSurface(key, "terminal");
  ui.openContextFile(key, FILE_A);
  host.on("close-tab", () => window.dispatchEvent(new Event("openchamber:close-tab")));
} else if (surface === "file-tree") {
  ui.openContextFile(key, FILE_A);
  ui.openContextFile(key, FILE_B);
  useUIStore.setState({ contextEditorVisible: false });
  host.on("close-tab", () => window.dispatchEvent(new Event("openchamber:close-tab")));
} else if (surface === "file-preview") {
  ui.openContextFile(key, FILE_A, { preview: true });
} else if (surface === "sizing") {
  useUIStore.setState({ isSidebarOpen: true, isMobile: false, sidebarWidth: 360, contextZoneSizes: { right: 640 } });
  ui.openContextSurface(key, "git");
} else if (surface === "git-badge") {
  useUIStore.setState({ workStatusPanelVisible: false });
  const git = useGitStore.getState();
  git.setActiveDirectory(DIRECTORY);
  const seeded = git.getDirectoryState(DIRECTORY);
  if (seeded) useGitStore.setState({
    directories: new Map([[DIRECTORY, {
      ...seeded,
      isGitRepo: true,
      status: { current: "main", tracking: null, ahead: 0, behind: 0, isClean: false, files: [{ path: FILE_A, index: " ", working_dir: "M" }] },
    }]]),
  });
} else if (surface === "pop-out") {
  useUIStore.setState({ isMobile: false });
  initializeRuntimeEndpoint({ apiBaseUrl: "http://localhost:5555", runtimeKey: "pop-out-test" });
  if (!restoring) ui.openContextSurface(key, "git");
  host.on("quit", () => Application.quit());
  host.on("open-terminal", () => ui.openContextSurface(key, "terminal"));
  host.on("switch-chat", () => {
    const directory = `${DIRECTORY}-other`;
    ui.openContextSurface(normalizeContextPanelDirectoryKey(directory), "terminal");
    useSessionUIStore.setState({ currentSessionId: `${SESSION}-other`, currentSessionDirectory: directory });
  });
  host.on("switch-runtime", () => switchRuntimeEndpoint({ apiBaseUrl: "http://localhost:4444" }));
} else if (surface === "diff") {
  ui.openContextPanelTab(key, { mode: "diff", diffScope: "working", targetDirectory: "/repo/other" });
} else if (surface === "walkthrough") {
  ui.openContextPanelTab(key, { mode: "walkthrough", targetDirectory: null });
} else if (surface === "terminal" || surface === "git") {
  ui.openContextSurface(key, surface);
}
void Storage.setItem(TABS_KEY, JSON.stringify(useUIStore.getState().contextPanelByDirectory[key]?.tabs.map((tab) => tab.id) ?? []));

useUIStore.setState({
  setActiveContextPanelTab: (directory: string, id: string) => { call(`select:${directory}:${id}`); ui.setActiveContextPanelTab(directory, id); },
  closeContextPanelTabs: (directory: string, ids: readonly string[]) => { call(`close-tabs:${directory}:${ids.join(",")}`); ui.closeContextPanelTabs(directory, ids); },
  closeContextZone: (directory, zone, options) => { call(`close-zone:${directory}:${zone}`); ui.closeContextZone(directory, zone, options); },
  toggleContextEditorTree: () => { call("toggle-tree"); ui.toggleContextEditorTree(); },
});

function WorkStatusCard() {
  call("work-status-card:setup");
  queueMicrotask(() => {
    setWorkStatusColumn(true, false);
    call("work-status-card:reserved");
  });
  return <Text testID="work-status-card">Card</Text>;
}

if (surface === "work-status") {
  queueMicrotask(() => useRightSlotStore.getState().workStatusHost?.mount(() => <WorkStatusCard />));
}

function CanvasCloseFixture() {
  const canvasState = useFileCanvasState();
  canvasState.setCanvasDirty(true);
  const selectedFile = { path: FILE_B, name: "beta.ts", type: "file" as const };
  const isSaving = signal(false);
  const saveDraft = async () => {
    if (surface !== "file-canvas-saving") return false;
    isSaving.set(true);
    await new Promise<void>((resolve) => { host.on("finish-save", () => resolve()); });
    isSaving.set(false);
    call("save-finished");
    return true;
  };
  const view = useHook(() => {
    const closeState = useFileCloseState();
    const fileClosing = useFileClosing({
      canvasState, closeState, draft: { setDraftContent() {} },
      fileDocument: { fileContent: "", setDesktopImageSrc() {}, setFileContent() {}, setFileError() {}, setLoadedFilePath() {} },
      fileOpening: { getNextOpenFile: () => null, handleSelectFile: async () => {} },
      fileSaving: { saveDraft, saveKeptDraft: async () => false },
      layout: { setShowMobilePageContent() {} },
      scope: { root: DIRECTORY },
      tabs: { selectedFile, openFiles: [selectedFile], removeOpenPath() {}, setSelectedPath() {} },
      isMobile: false, visible: true, onCloseFile: undefined, registerCloseTab: () => () => {},
    });
    return { closeState, fileClosing };
  });
  const register = RegisterFileTabClose();
  if (register) cleanup(register((paths, close) => view().fileClosing.closeFiles(paths, close)));
  host.on("ask-again", () => {
    canvasState.setCanvasDirty(true);
    view().fileClosing.closeFiles([FILE_B], () => call("closed-again"));
  });
  return renderFileDiscardDialog({
    get draft() { return { isSaving: isSaving() }; },
    get closeState() { return view().closeState; },
    get fileClosing() { return view().fileClosing; },
    testID: "canvas-close",
  });
}

function ClosableBody(props: { name: string }) {
  cleanup(RegisterCloseTabContext()(() => call(`shortcut:${props.name}`)));
  return <View testID={`closable-${props.name}`} role="button" onPress={() => {}} class="h-20 w-40"><Text>{props.name}</Text></View>;
}

function TwoPanels() {
  const panel = (zone: "bottom" | "right") => (
    <ContextPanelScreen zone={zone} testID={`panel-${zone}`} files={<ClosableBody name="file" />} terminal={() => <ClosableBody name="terminal" />} />
  );
  return <>
    <View class="h-full w-[500px]">{panel("bottom")}</View>
    {panel("right")}
  </>;
}

function TypingFixture() {
  const text = signal("");
  return <Input testID="body-field" label="File" value={text()} onChange={(next) => {
    text.set(next);
    for (const tab of useUIStore.getState().contextPanelByDirectory[key]?.tabs ?? []) ui.pinContextPanelTab(key, tab.id);
  }} />;
}

function Panel(props: { availableSize?: number }) {
  return (
    <ContextPanelScreen
      testID="panel"
      availableSize={props.availableSize}
      git={() => <Text testID="body-git">Git body</Text>}
      terminal={() => <Text testID="body-terminal">Terminal body</Text>}
      files={surface === "file-preview" ? <TypingFixture /> : surface === "file-canvas" || surface === "file-canvas-saving" ? <CanvasCloseFixture /> : <Text testID="body-files">Files body</Text>}
      diff={(pane) => <Text testID="body-diff">{`Diff body ${pane.tab().diffScope ?? ""} ${pane.visible() ? "shown" : "hidden"}`}</Text>}
      walkthrough={(pane) => <Text testID="body-walkthrough">{`Walkthrough body ${pane.directory()}`}</Text>}
    />
  );
}

function WindowTestComposer() {
  const attachments = createChatDraftIdentity(getRuntimeKey(), DIRECTORY, SESSION);
  useInputStore.getState().setComposerAddress({ inline: { directory: DIRECTORY, sessionKey: SESSION }, attachments });
  setComposerFocusForwarder(focusContextPanelOwner(() => {
    call(`focus:${readLinkedReferences(attachments).map((reference) => reference.title).join(",")}`);
  }));
  cleanup(() => setComposerFocusForwarder(null));
  const submit = () => {
    const context = takeComposerContext(null, attachments);
    for (const part of context.parts) call(`sent:${part.metadata.openchamberContext.kind}:${part.text.includes("Review")}`);
  };
  return <View testID="chat" onPress={submit}><Text>Chat</Text></View>;
}

function attachTestPage() {
  attachReceivedPageToComposer({
    receivedId: "rp_test", shareId: null, host: "example.test", status: "open", kind: "page", wantsAnswer: false,
    expiresAt: null, attemptsLeft: null, opened: true, title: "Review notes", source: { format: "message", text: "Review", summary: null },
    answer: null, via: "link", sender: null,
  });
}

function WindowTestPanel(props: Pick<ContextPanelScreenProps, "zone" | "availableSize" | "variant" | "detached">) {
  return (
    <ContextPanelScreen
      zone={props.zone}
      availableSize={props.availableSize}
      variant={props.variant}
      detached={props.detached}
      testID={`${props.variant ? "popped" : "docked"}-${props.zone}`}
      git={() => <View onPress={attachTestPage} testID="git-content"><Text>Git body</Text></View>}
      terminal={() => <Text testID="terminal-content">Terminal body</Text>}
    />
  );
}

mount(() => surface === "pop-out" ? (
  <Window id="main">
    {() => <AppShell testID="shell" center={<WindowTestComposer />} contextPanels={WindowTestPanel} />}
  </Window>
) : surface === "sizing" || surface === "git-badge" ? (
  <AppShell
    testID="shell"
    sidebar={<Text>Sidebar</Text>}
    center={<Text>Chat</Text>}
    renderContextPanel={(availableSize) => <Panel availableSize={availableSize()} />}
  />
) : (
  <View class="h-[800px] w-[1280px] flex-row bg-background">
    <View class="flex-1" />
    {surface === "work-status" ? <WorkStatusColumn /> : null}
    {surface === "two-panels" ? <TwoPanels /> : <Panel />}
  </View>
));
