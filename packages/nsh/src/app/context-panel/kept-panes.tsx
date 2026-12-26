import { cleanup, context, effect, signal, untracked, View } from "nsh";
import type { Accessor, JSX, Point } from "nsh";

import { subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { isPluginContextPanelMode } from "@/lib/surfaces/modes";
import type { ContextPanelMode } from "@/lib/surfaces/modes";
import { CONTEXT_ZONES, zoneOfMode } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import type { ContextPanelTab } from "@/stores/ui/types";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { RegisterCloseTabContext } from "../../host/close-tab-place";
import type { RegisterCloseTab } from "../../host/close-tab-place";
import { memo, select } from "../../state/bind";
import { ArrowKeyRegion } from "../../ui/arrow-key-region";
import type { Region } from "../../ui/arrow-key-region";
import { ContextPanelHeaderSlotProvider } from "../../ui/context-panel-header-slot";
import type { ContextPanelHeaderSlot } from "../../ui/context-panel-header-slot";
import { PaneDialogsContext } from "../../ui/pane-dialogs";
import { TabDragOutContext } from "../../ui/zone-drag";
import type { TabDragOut } from "../../ui/zone-drag";
import { PaneZoneContext } from "../../ui/zone-pane";
import { drawnHere, PageRoot } from "../../web/page/page-root";
import { RegisterFileTabClose } from "../files/tab-close";
import type { CloseFileTabs } from "../files/tab-close";
import { liveBrowserTabs } from "../browser/live-tabs";
import { guestTabsOf, seenGuestTabs } from "./guest-panes";

const MOVABLE: ReadonlySet<ContextPanelMode> = new Set(["git", "diff", "walkthrough", "terminal", "file", "browser", "chat"]);
const KEPT_BEHIND: ReadonlySet<ContextPanelMode> = new Set(["git", "diff", "walkthrough", "terminal"]);
const PAGES_HEADER: ReadonlySet<ContextPanelMode> = new Set(["file", "chat", "browser"]);

export const isMovable = (tab: Pick<ContextPanelTab, "mode">) => MOVABLE.has(tab.mode) || isPluginContextPanelMode(tab.mode);

type Pane = { key: string; tab: ContextPanelTab; directory?: string };

export type ZoneFrame = {
  directory: Accessor<string>;
  detached: Accessor<boolean>;
  tabs: Accessor<readonly ContextPanelTab[]>;
  bodyTab: Accessor<ContextPanelTab | null>;
  shownId: Accessor<string | null>;
  isOpen: Accessor<boolean>;
  panelOpen: Accessor<boolean>;
  toolbar: ContextPanelHeaderSlot;
  registerCloseTab: RegisterCloseTab;
  arrowKeys: Region;
  testID: Accessor<string | undefined>;
  startDrag: (mode: ContextPanelMode, isOutside: (point: Point) => boolean) => TabDragOut | null;
  render: (pane: PaneHome) => JSX.Element;
};

export type PaneHome = { tab: Accessor<ContextPanelTab>; zone: Accessor<ZoneFrame>; visible: Accessor<boolean>; directory?: string };

type Frames = Partial<Record<ContextZone, ZoneFrame>>;

export function createKeptPanes() {
  const frames = signal<Frames>({});
  const elements = signal<ReadonlyMap<string, JSX.Element>>(new Map());
  const seenGuests = signal<ReadonlySet<string>>(new Set());
  const runtimeGeneration = signal(0);
  const editorFile = signal<{ close: () => void } | null>(null);
  const browserPanes = signal<readonly { key: string; id: string; directory: string }[]>([]);
  let closeFileTabs: CloseFileTabs | undefined;

  const keyOf = (tab: Pick<ContextPanelTab, "id" | "mode"> & Partial<ContextPanelTab>, directory: string): string => {
    if (tab.mode === "file") return "file";
    if (isPluginContextPanelMode(tab.mode)) return `guest:${runtimeGeneration()}:${tab.id}`;
    const ownDirectory = tab.mode === "browser" || (tab.mode === "chat" && !tab.targetDirectory) ? directory : tab.targetDirectory ?? "";
    const ownPath = tab.mode === "browser" || KEPT_BEHIND.has(tab.mode) ? "" : tab.targetPath ?? "";
    return JSON.stringify([tab.mode, tab.id, ownPath, ownDirectory]);
  };

  return {
    frames,
    elements,
    seenGuests,
    runtimeGeneration,
    editorFile,
    browserPanes,
    keyOf,
    join(zone: ContextZone, frame: ZoneFrame) {
      frames.set({ ...untracked(frames), [zone]: frame });
      cleanup(() => {
        const { [zone]: left, ...rest } = untracked(frames);
        if (left === frame) frames.set(rest);
      });
    },
    place: (key: string): JSX.Element => elements().get(key) ?? null,
    registerFileTabClose(handler: CloseFileTabs) {
      closeFileTabs = handler;
      return () => { if (closeFileTabs === handler) closeFileTabs = undefined; };
    },
    registerEditorFile(close: () => void) {
      const file = { close };
      editorFile.set(file);
      return () => { if (untracked(editorFile) === file) editorFile.set(null); };
    },
    closeFileTabs: () => closeFileTabs,
  };
}

export type KeptPanes = ReturnType<typeof createKeptPanes>;

export const KeptPanesContext = context<KeptPanes | null>(null);

function followCloseTabPlace(place: Accessor<RegisterCloseTab>): RegisterCloseTab {
  const held = new Set<{ close: () => void; priority?: number; release: () => void }>();
  effect(() => {
    const register = place();
    untracked(() => {
      for (const target of held) {
        target.release();
        target.release = register(target.close, target.priority);
      }
    });
  });
  return (close, priority) => {
    const target = { close, priority, release: untracked(place)(close, priority) };
    held.add(target);
    return () => {
      held.delete(target);
      target.release();
    };
  };
}

function KeptPane(props: { panes: KeptPanes; pane: Pane }) {
  const { panes } = props;
  const { key, tab: first, directory } = untracked(() => props.pane);
  const placement = select(useUIStore, (state) => state.contextSurfaceZones);
  let last: ZoneFrame | undefined;
  const home = memo(() => zoneOfMode(placement() ?? {}, first.mode));
  const homeFrame = memo(() => {
    last = panes.frames()[home()] ?? last;
    return last;
  });
  const fallback = Object.values(untracked(panes.frames))[0];
  const zone = () => homeFrame() ?? fallback;
  const tab = () => props.pane.tab;
  const isZoneTab = memo(() => zone().shownId() === tab().id
    && (directory === undefined || normalizeContextPanelDirectoryKey(zone().directory()) === directory));
  const visible = memo(() => zone().isOpen() && isZoneTab());
  const registerCloseTab = first.mode === "file" ? panes.registerEditorFile : followCloseTabPlace(memo(() => zone().registerCloseTab));
  const arrowKeys: Region = { shown: visible, within: () => zone().arrowKeys };
  const dialogs = signal<readonly JSX.Element[]>([]);
  const hostDialogs = drawnHere((added: JSX.Element) => {
    dialogs.set([...untracked(dialogs), added]);
    return () => dialogs.set(untracked(dialogs).filter((entry) => entry !== added));
  });
  const element = (
    <ContextPanelHeaderSlotProvider value={PAGES_HEADER.has(first.mode) || !isZoneTab() ? null : zone().toolbar}>
      <RegisterCloseTabContext.Provider value={registerCloseTab}>
        <RegisterFileTabClose.Provider value={panes.registerFileTabClose}>
          <ArrowKeyRegion.Provider value={first.mode === "file" ? arrowKeys : null}>
            <TabDragOutContext.Provider value={first.mode === "terminal" ? (isOutside) => zone().startDrag("terminal", isOutside) : null}>
              <PaneZoneContext.Provider value={home}>
                <PaneDialogsContext.Provider value={hostDialogs}>
                  <View class="absolute inset-0 flex-col">{untracked(() => zone().render({ tab, zone, visible, directory }))}</View>
                </PaneDialogsContext.Provider>
              </PaneZoneContext.Provider>
            </TabDragOutContext.Provider>
          </ArrowKeyRegion.Provider>
        </RegisterFileTabClose.Provider>
      </RegisterCloseTabContext.Provider>
    </ContextPanelHeaderSlotProvider>
  );
  untracked(() => panes.elements.set(new Map(panes.elements()).set(key, element)));
  cleanup(() => {
    const rest = new Map(untracked(panes.elements));
    if (rest.get(key) !== element) return;
    rest.delete(key);
    panes.elements.set(rest);
  });
  return <>{() => dialogs()}</>;
}

export function KeptPanesOwner(props: { panes: KeptPanes }) {
  const { panes } = props;
  const frames = () => CONTEXT_ZONES.flatMap((zone) => panes.frames()[zone] ?? []);
  const tabs = () => frames()[0]?.tabs() ?? [];

  effect(() => {
    panes.runtimeGeneration();
    const guests = guestTabsOf(tabs(), () => true);
    const shown = frames().map((frame) => frame.shownId());
    untracked(() => {
      const listed = seenGuestTabs(panes.seenGuests(), guests, null);
      panes.seenGuests.set(shown.reduce((seen, id) => seenGuestTabs(seen, guests, id), listed));
    });
  });
  cleanup(subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey === previousRuntimeKey) return;
    panes.seenGuests.set(new Set());
    panes.runtimeGeneration.update((count) => count + 1);
  }));

  const browserFrame = () => frames().find((frame) => frame.bodyTab()?.mode === "browser" && frame.isOpen());
  const browsers = liveBrowserTabs(memo(() => {
    const frame = browserFrame();
    const tabId = frame?.bodyTab()?.id;
    return frame && tabId ? { directory: normalizeContextPanelDirectoryKey(frame.directory()), tabId } : null;
  }, (a, b) => a?.directory === b?.directory && a?.tabId === b?.tabId));

  let files: Pane | undefined;
  let shownBefore = { directory: "", keys: new Set<string>() };
  const pinned = memo((): Pane[] => {
    const wanted = new Map<string, Pane>();
    for (const frame of frames()) {
      const tab = frame.bodyTab();
      if (!tab || !MOVABLE.has(tab.mode) || tab.mode === "browser") continue;
      const key = panes.keyOf(tab, frame.directory());
      wanted.set(key, { key, tab });
    }
    const directory = frames()[0]?.directory() ?? "";
    if (shownBefore.directory !== directory || frames().some((frame) => frame.detached())) shownBefore = { directory, keys: new Set() };
    for (const { key, tab } of wanted.values()) if (KEPT_BEHIND.has(tab.mode)) shownBefore.keys.add(key);
    const open = new Map(tabs().filter((tab) => KEPT_BEHIND.has(tab.mode)).map((tab) => [panes.keyOf(tab, directory), tab]));
    for (const key of shownBefore.keys) {
      const tab = open.get(key);
      if (tab) wanted.set(key, { key, tab });
      else shownBefore.keys.delete(key);
    }
    files = wanted.get("file") ?? files;
    if (files) wanted.set(files.key, files);
    for (const tab of tabs()) {
      if (!isPluginContextPanelMode(tab.mode) || !panes.seenGuests().has(tab.id)) continue;
      const key = panes.keyOf(tab, "");
      wanted.set(key, { key, tab });
    }
    if (frames().length > 0 && !frames().some((frame) => frame.detached())) {
      for (const { directory: home, tab } of browsers()) {
        const key = panes.keyOf(tab, home);
        wanted.set(key, { key, tab, directory: home });
      }
    }
    return [...wanted.values()];
  });
  effect(() => {
    const kept = pinned().flatMap((pane) => (pane.directory === undefined ? [] : [{ key: pane.key, id: pane.tab.id, directory: pane.directory }]));
    untracked(() => panes.browserPanes.set(kept));
  });
  return <PageRoot surface="context" over>{() => <Each of={pinned()} key={(pane) => pane.key}>{(pane) => <KeptPane panes={panes} pane={pane()} />}</Each>}</PageRoot>;
}
