import { cleanup, computed, createAnimatedValue, effect, signal, Text, View } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { getRelativePathLabel } from "@/components/layout/contextPanelPaths";
import { isPluginContextPanelMode } from "@/lib/surfaces/modes";
import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";
import { CONTEXT_ZONE_DEFAULT_WIDTH } from "@/lib/workspace/zones";
import type { ContextZone } from "@/lib/workspace/zones";
import type { ContextPanelTab } from "@/stores/ui/types";
import { clampContextEditorTreeWidth } from "@/stores/useUIStore";

import { direction, t, translate } from "../lib/i18n";
import { workStatusHostHeight } from "../ported/components/layout/rightSlot";
import { memo } from "../state/bind";
import { Button } from "./button";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { ContextPagesHeader } from "./context-pages-header";
import { ContextPanelOpenChatButton, ContextPanelOpenChatMenuItem } from "./context-panel-chat-actions";
import { ContextPanelHeaderSlotProvider, createContextPanelHeaderSlot, useInContextPanelHeader } from "./context-panel-header-slot";
import { ContextPanelRevealMenuItem } from "./context-panel-reveal-menu-item";
import type { ContextPanelRevealMenuItemProps } from "./context-panel-reveal-menu-item";
import { ContextPanelContent } from "./context-sidebar-tab";
import { ContextZoneWindowButtons } from "./context-zone-window-buttons";
import { Edge } from "./edge";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { PullRequestPanelContent } from "./pull-request-panel-content";
import { ReceivedPagesTab } from "./received-pages-tab";
import { ProjectContextPanel } from "./right-sidebar-tabs";
import { SortableTabsStrip } from "./sortable-tabs-strip";
import type { SortableTabsStripProps } from "./sortable-tabs-strip";
import { SubagentsPanel } from "./subagents-panel";
import { Tooltip } from "./tooltip";
import { TrackerItemView } from "./tracker-item-view";
import { WorkflowsPanel } from "./workflows-panel";
import { ZoneMoveMenuItems } from "./zone-move-menu-items";
import { DockedPanelSurfaceContext } from "./zone-pane";

type PanelTab = { tab: ContextPanelTab; item: SortableTabsStripProps["items"][number] };

export type ContextPanelProps = {
  zone?: ContextZone;
  variant?: "center" | "side";
  activeTab?: ContextPanelTab | null;
  tabs?: readonly PanelTab[];
  open?: boolean;
  exposed?: boolean;
  expanded?: boolean;
  size?: number;
  availableSize?: number;
  expandedChatSize?: number;
  workStatus?: { columnWidth: number; beside: boolean; content?: JSX.Element };
  chatCovered?: boolean;
  leftZoneShown?: boolean;
  rightSlotFilled?: boolean;
  effectiveDirectory?: string;
  directoryKey?: string;
  layoutDirection?: "ltr" | "rtl";
  modeLabel?: string;
  modeIcon?: JSX.Element;
  headerToolbar?: JSX.Element;
  retainedContent?: JSX.Element;
  keptContent?: JSX.Element;
  fileVisibility?: { tree: boolean; editor: boolean; treeSide: "left" | "right"; treeWidth: number; hasEditorFile: boolean };
  closeLabel?: string;
  onClose?: () => void;
  onToggleExpanded?: () => void;
  onDetach?: () => void;
  onToggleFileTree?: () => void;
  onToggleFileEditor?: () => void;
  onNewBrowserTab?: () => void;
  onSelectTab?: (id: string) => void;
  onCloseTabs?: (ids: string[]) => void;
  onPinTab?: (id: string) => void;
  onReorder?: SortableTabsStripProps["onReorder"];
  onTabDragOut?: SortableTabsStripProps["onTabDragOut"];
  onHeaderDragOut?: (tab: ContextPanelTab, translation: Point) => void;
  onCopyPath?: (path: string, relative: boolean) => void;
  fileReveal?: Pick<ContextPanelRevealMenuItemProps, "revealPath" | "isBrowserClient" | "foreignDisk">;
  onResizeEnd?: (size: number, mode: "zone" | "expanded-chat" | "file-tree") => void;
  testID?: string;
};

const MULTI_INSTANCE_MODES = new Set(["file", "chat", "browser", "pr", "pages"]);
const PANEL_TONE =
  "bg-oc-panel-card shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]";

function PanelEdge() {
  return (
    <>
      <Edge radius={10} class="z-50 border-oc-elevation-ring" />
      <View class="pointer-events-none absolute inset-x-0 top-0 z-50 hidden h-[0.5px] bg-white/6 dark:flex" />
    </>
  );
}

function MenuRow(props: { icon: IconName; label: string; disabled?: boolean; onSelect: () => void }) {
  return (
    <ContextMenuItem accessibilityLabel={props.label} disabled={props.disabled} onSelect={props.onSelect}>
      <Icon name={props.icon} class="me-2 size-4 text-muted-foreground" />
      <Text class="shrink">{props.label}</Text>
    </ContextMenuItem>
  );
}

function HeaderButton(props: { label: string; icon: IconName; onPress?: () => void; tooltip?: string; pressed?: boolean; testID?: string }) {
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{props.tooltip ?? props.label}</Text>}>
      <Button testID={props.testID} variant="ghost" size="sm" class="size-7 p-0" pressed={props.pressed} accessibilityLabel={props.label} onPress={props.onPress}>
        <Icon name={props.icon} class="size-4" />
      </Button>
    </Tooltip>
  );
}

function HeaderAwareContextContent() {
  return <ContextPanelContent inPanelHeader={useInContextPanelHeader()} />;
}

function PanelBody(props: ContextPanelProps) {
  const directory = () => props.effectiveDirectory ?? "";
  const shown = memo(() => {
    const tab = props.activeTab;
    return tab ? { id: tab.id, mode: tab.mode, targetPath: tab.targetPath, targetDirectory: tab.targetDirectory } : null;
  }, (a, b) => a === b || Boolean(a && b && a.id === b.id && a.mode === b.mode && a.targetPath === b.targetPath && a.targetDirectory === b.targetDirectory));
  return () => {
    const tab = shown();
    if (!tab) return null;
    if (!props.exposed && props.exposed !== undefined && (tab.mode === "workflows" || tab.mode === "subagents")) return null;
    switch (tab.mode) {
      case "context":
        return props.retainedContent ?? <HeaderAwareContextContent />;
      case "pr":
        return tab.targetPath ? (
          <TrackerItemView url={tab.targetPath} directory={tab.targetDirectory ?? directory()} panelDirectory={directory()} tabId={tab.id} foreign={Boolean(tab.targetDirectory)} visible={props.open === true} />
        ) : <PullRequestPanelContent directory={directory()} />;
      case "notes":
        return props.retainedContent ?? <ProjectContextPanel visible={props.open === true} />;
      case "workflows":
        return props.retainedContent ?? <WorkflowsPanel directory={directory() || null} />;
      case "subagents":
        return props.retainedContent ?? <SubagentsPanel directory={directory() || null} />;
      case "pages":
        return props.retainedContent ?? (tab.targetPath ? null : <ReceivedPagesTab />);
      default:
        return props.retainedContent;
    }
  };
}

export function ContextPanel(props: ContextPanelProps) {
  const zone = () => props.zone ?? "right";
  const rtl = () => (props.layoutDirection ?? direction()) === "rtl";
  const center = () => props.variant === "center";
  const vertical = () => center() || zone() === "bottom";
  const open = computed(() => Boolean(props.open && props.activeTab && !(vertical() && props.chatCovered)));
  const treeOnly = () => !vertical() && props.activeTab?.mode === "file" && !props.fileVisibility?.editor;
  const expanded = () => open() && props.expanded === true && !treeOnly() && !props.variant;
  const workStatusWidth = () => zone() === "right" && !props.chatCovered ? props.workStatus?.columnWidth ?? 0 : 0;
  const beside = () => workStatusWidth() > 0 && props.workStatus?.beside === true && !expanded();
  const minimum = () => vertical() ? 160 : 320;
  const chatMinimum = () => vertical() ? 200 : 320;
  const clamp = (value: number, available = props.availableSize) => {
    const maximum = available === undefined ? Infinity : Math.max(minimum(), available - chatMinimum());
    return Math.min(maximum, Math.max(minimum(), Math.round(value)));
  };
  const panelOffset = () => beside() ? workStatusWidth() : 0;
  const clampDrag = (value: number) => {
    const available = props.availableSize;
    if (treeOnly()) return Math.min(clampContextEditorTreeWidth(value), available ?? Infinity);
    return clamp(value, available === undefined ? undefined : available - panelOffset());
  };
  const liveSize = signal<number | null>(null);
  const size = () => {
    const live = liveSize();
    if (live !== null) return clampDrag(live);
    if (treeOnly() && props.fileVisibility) return props.fileVisibility.treeWidth;
    if (expanded() && props.availableSize !== undefined) {
      return Math.max(minimum(), props.availableSize - Math.max(chatMinimum(), props.expandedChatSize ?? chatMinimum()));
    }
    const suggested = props.size ?? (vertical() ? 320 : CONTEXT_ZONE_DEFAULT_WIDTH);
    return clamp(Number.isFinite(suggested) ? suggested : vertical() ? 320 : CONTEXT_ZONE_DEFAULT_WIDTH);
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const bodyWidth = () => vertical() ? undefined : Math.max(0, size() - 14);
  const bodyHeight = () => vertical() && !center() ? Math.max(0, size() - 16) : undefined;
  const visible = () => open() && props.exposed !== false;

  const drag = createAnimatedValue(0);
  let dragStart = 0;
  let dragEpoch = 0;
  let following: ReturnType<typeof setInterval> | undefined;
  const stopFollowing = () => {
    dragEpoch += 1;
    if (following !== undefined) clearInterval(following);
    following = undefined;
  };
  cleanup(stopFollowing);
  const sizeAt = (translation: number) => {
    const sign = zone() === "left" ? 1 : -1;
    return dragStart + translation * sign * (vertical() || !rtl() ? 1 : -1);
  };
  const resize = (size: number) => {
    if (!open()) return;
    if (treeOnly()) props.onResizeEnd?.(size, "file-tree");
    else if (expanded() && props.availableSize !== undefined) props.onResizeEnd?.(props.availableSize - size, "expanded-chat");
    else props.onResizeEnd?.(size, "zone");
  };
  let focusSink: ViewRef | undefined;
  let previouslyOpen = open();
  effect(() => {
    const now = open();
    if (now && !previouslyOpen) focusSink?.focus();
    if (!now) {
      stopFollowing();
      liveSize.set(null);
    }
    previouslyOpen = now;
  });

  const menu = signal<{ id: string; point: Point } | null>(null);
  let card: ViewRef | undefined;
  const openMenu = async (id: string, point: Point) => {
    const frame = await card?.measure();
    if (!frame || !open()) return;
    menu.set({ id, point: { x: point.x - frame.pagePosition.x, y: point.y - frame.pagePosition.y } });
  };
  const mode = () => props.activeTab?.mode;
  const modeLabel = () => {
    const current = mode();
    return props.modeLabel ?? (current && isPluginContextPanelMode(current)
      ? t("contextRail.surface.plugin")
      : translate(CONTEXT_SURFACES.find((surface) => surface.mode === current)?.labelKey ?? "contextPanel.mode.context"));
  };
  const multiInstance = computed(() => MULTI_INSTANCE_MODES.has(mode() ?? ""));
  const toolbar = createContextPanelHeaderSlot();
  const headerSlot = () => !multiInstance() && !props.headerToolbar && mode() !== "subagents" ? toolbar : null;
  const modeTabs = () => props.tabs?.filter(({ tab }) => tab.mode === mode()) ?? [];
  const menuTabs = () => modeTabs().map(({ tab }) => tab.id);
  const menuTarget = () => modeTabs().find(({ tab }) => tab.id === menu()?.id);
  const idsAround = (side: "left" | "right") => {
    const ids = menuTabs();
    const index = ids.findIndex((id) => id === menu()?.id);
    if (index < 0) return [];
    return (side === "left") !== rtl() ? ids.slice(0, index) : ids.slice(index + 1);
  };
  const filePath = () => menuTarget()?.tab.mode === "file" ? menuTarget()?.tab.targetPath : null;
  const copyPath = (relative: boolean) => {
    const path = filePath();
    if (path) props.onCopyPath?.(relative ? getRelativePathLabel(path, props.effectiveDirectory ?? "") : path, relative);
  };

  return (
    <View
      testID={props.testID}
      class={`relative min-h-0 shrink-0 overflow-hidden ${center() ? "w-full flex-1 bg-background" : vertical() ? "w-full" : "h-full"}`}
      style={center() ? undefined : vertical()
        ? { height: open() ? size() : 0, maxHeight: "100%" }
        : { width: open() ? size() + panelOffset() : workStatusWidth(), maxWidth: "100%" }}
    >
      <View class="absolute size-0 overflow-hidden" ref={(ref) => { focusSink = ref; }} focusable accessibilityElementsHidden />
      {zone() === "right" && props.workStatus?.content ? (
        <View class={`absolute inset-y-0 flex-row ${beside() ? "start-0" : "end-0"}`} style={{ visibility: props.chatCovered ? "hidden" : "visible" }}
          onLayout={({ bounds }) => workStatusHostHeight.set(bounds.size.height > 0 ? bounds.size.height : null)}>
          {props.workStatus.content}
        </View>
      ) : null}
      {open() && !center() ? (
        <View
          testID={id("resize")}
          class={vertical() ? "absolute inset-x-0 top-1 z-50 h-2" : `absolute bottom-2 top-0 z-50 w-2 ${zone() === "right" ? "start-1" : "end-1"}`}
          style={{ cursor: vertical() ? "row-resize" : "col-resize", marginStart: panelOffset() }}
          role="adjustable"
          accessibilityLabel={t("contextPanel.actions.resizePanelAria")}
          accessibilityValue={{ now: size() }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ actionName }) => {
            if (actionName === "increment" || actionName === "decrement") resize(clampDrag(size() + (actionName === "increment" ? 10 : -10)));
          }}
          pan={vertical() ? { y: drag } : { x: drag }}
          onPanStart={() => {
            dragStart = size();
            stopFollowing();
            drag.set(0);
            const epoch = dragEpoch;
            following = setInterval(() => {
              void drag.getValue().then((delta) => {
                if (epoch === dragEpoch) liveSize.set(sizeAt(delta));
              });
            }, 16);
          }}
          onPanEnd={({ translation }) => {
            const finalSize = clampDrag(sizeAt(vertical() ? translation.y : translation.x));
            stopFollowing();
            liveSize.set(null);
            resize(finalSize);
          }}
        />
      ) : null}
      {open() ? (
        <View
          testID={id("card")}
          ref={(ref) => { card = ref; }}
          class={`relative z-10 mb-2 min-h-0 shrink-0 overflow-hidden rounded-[10px] ${PANEL_TONE} ${vertical() && !center() ? "mt-2" : "flex-1"}`}
          style={{
            width: bodyWidth(),
            height: bodyHeight(),
            marginStart: vertical() ? (props.leftZoneShown || center() ? 0 : 8) : (zone() === "right" ? 8 + panelOffset() : 6),
            marginEnd: vertical() && !props.rightSlotFilled && !center() ? 6 : 0,
            pointerEvents: visible() ? "auto" : "none",
          }}
          accessibilityElementsHidden={!visible()}
        >
          <DockedPanelSurfaceContext.Provider value={true}>
          <View
            testID={id("header")}
            class="min-h-10 flex-row items-stretch border-b border-border"
            onPanEnd={({ translation }) => {
              const tab = props.activeTab;
              if (tab && Math.hypot(translation.x, translation.y) >= 8) props.onHeaderDragOut?.(tab, translation);
            }}
          >
            {multiInstance() ? (
              <ContextPagesHeader tab={props.activeTab ?? null} directoryKey={props.directoryKey ?? null}>
                <SortableTabsStrip
                  testID={id("tabs")}
                  items={modeTabs().map(({ item }) => item)}
                  activeId={props.activeTab?.id ?? null}
                  label={t("sortableTabsStrip.aria.tabs")}
                  closeLabel={(label) => t("contextPanel.tab.closeTabAria", { label })}
                  onSelect={(tabId) => props.onSelectTab?.(tabId)}
                  onClose={(tabId) => props.onCloseTabs?.([tabId])}
                  onReorder={props.onReorder}
                  onDoubleClickTab={props.onPinTab}
                  onTabDragOut={props.onTabDragOut}
                  onTabContextMenu={(id, point) => void openMenu(id, point)}
                  scrollWithWheel={mode() === "file"}
                  tabHeight={40}
                  direction={rtl() ? "rtl" : "ltr"}
                />
              </ContextPagesHeader>
            ) : props.headerToolbar ?? (
              <>
                {toolbar().length === 0 ? (
                  <View class="min-w-0 flex-1 flex-row items-center gap-1.5 px-3">
                    {props.modeIcon}
                    <Text class="truncate text-[13.5px] leading-[20px] text-foreground">{modeLabel()}</Text>
                  </View>
                ) : (
                  <View testID={id("header-slot")} class="min-w-0 flex-1 flex-row items-stretch ps-1.5">{toolbar()}</View>
                )}
              </>
            )}
            <View class="h-10 shrink-0 flex-row items-center gap-1 self-start px-1.5">
              {mode() === "browser" ? <HeaderButton testID={id("new-tab")} icon="add" label={t("contextPanel.browser.newTab")} onPress={props.onNewBrowserTab} /> : null}
              {mode() === "file" && props.fileVisibility ? (["left", "right"] as const).map((side) => {
                const files = props.fileVisibility;
                if (!files) return null;
                const tree = side === files.treeSide;
                if (!tree && !files.hasEditorFile) return null;
                const shown = tree ? files.tree : files.editor;
                return <HeaderButton
                  testID={id(tree ? "tree" : "editor")}
                  icon={side === "left" ? "layout-left" : "layout-right"}
                  label={t(tree ? "contextRail.editorTree.toggle" : "contextRail.editor.toggle")}
                  tooltip={t(tree ? shown ? "contextTooltips.panel.hideFileTree" : "contextTooltips.panel.showFileTree" : shown ? "contextTooltips.panel.hideFileEditor" : "contextTooltips.panel.showFileEditor")}
                  pressed={shown}
                  onPress={tree ? props.onToggleFileTree : props.onToggleFileEditor}
                />;
              }) : null}
              <ContextPanelOpenChatButton tab={props.activeTab} directoryKey={props.directoryKey ?? ""} effectiveDirectory={props.effectiveDirectory ?? ""} hidden={Boolean(props.variant)} />
              <ContextZoneWindowButtons
                testID={id("window")}
                expandable={!treeOnly() && !props.variant}
                expanded={expanded()}
                onToggleExpanded={() => props.onToggleExpanded?.()}
                onDetach={props.variant ? undefined : props.onDetach}
              />
              <HeaderButton testID={id("close")} icon="close" label={props.closeLabel ?? t("contextPanel.actions.closePanel")} onPress={props.onClose} />
            </View>
          </View>
          <View class="relative min-h-0 flex-1 overflow-hidden">
            <ContextPanelHeaderSlotProvider value={headerSlot()}>
              <PanelBody {...props} open={open()} exposed={visible()} />
              {props.keptContent}
            </ContextPanelHeaderSlotProvider>
          </View>
          </DockedPanelSurfaceContext.Provider>
          <PanelEdge />
          {menu() && props.directoryKey ? (
            <View class="absolute size-0" style={{ left: menu()?.point.x ?? 0, top: menu()?.point.y ?? 0 }}>
              <ContextMenu trigger={<View />} open popupClass="w-52" onOpenChange={(open) => { if (!open) menu.set(null); }}>
                <ContextPanelOpenChatMenuItem tab={menuTarget()?.tab} directoryKey={props.directoryKey} effectiveDirectory={props.effectiveDirectory ?? ""} hidden={Boolean(props.variant)} />
                {filePath() ? (
                  <>
                    <MenuRow icon="link" label={t("sidebarFilesTree.menu.copyPath")} onSelect={() => copyPath(false)} />
                    <MenuRow icon="file-copy-2" label={t("filesView.tree.menu.copyRelativePath")} onSelect={() => copyPath(true)} />
                    <ContextPanelRevealMenuItem filePath={filePath() ?? ""} directory={props.effectiveDirectory ?? ""} {...props.fileReveal} />
                    <ContextMenuSeparator />
                  </>
                ) : null}
                <MenuRow icon="close" label={t("contextPanel.tab.menu.close")} onSelect={() => props.onCloseTabs?.([menu()?.id ?? ""])} />
                <ContextMenuSeparator />
                <MenuRow icon="expand-horizontal" label={t("contextPanel.tab.menu.closeOthers")} disabled={menuTabs().length < 2} onSelect={() => props.onCloseTabs?.(menuTabs().filter((id) => id !== menu()?.id))} />
                <MenuRow icon="expand-left" label={t("contextPanel.tab.menu.closeToLeft")} disabled={!idsAround("left").length} onSelect={() => props.onCloseTabs?.(idsAround("left"))} />
                <MenuRow icon="expand-right" label={t("contextPanel.tab.menu.closeToRight")} disabled={!idsAround("right").length} onSelect={() => props.onCloseTabs?.(idsAround("right"))} />
                <ContextMenuSeparator />
                <MenuRow icon="close-circle" label={t("contextPanel.tab.menu.closeAll")} disabled={menuTabs().length < 2} onSelect={() => props.onCloseTabs?.(menuTabs())} />
                {props.activeTab ? <><ContextMenuSeparator /><ZoneMoveMenuItems mode={props.activeTab.mode} /></> : null}
              </ContextMenu>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
