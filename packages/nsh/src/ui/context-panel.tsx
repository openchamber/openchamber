import { cleanup, computed, createAnimatedValue, createMotion, effect, PanResponder, platform, reduceMotion, signal, Text, untracked, View } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { getRelativePathLabel } from "@/components/layout/contextPanelPaths";
import { isPluginContextPanelMode } from "@/lib/surfaces/modes";
import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";
import type { ContextZone } from "@/lib/workspace/zones";
import type { ContextPanelTab } from "@/stores/ui/types";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t, translate } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { ContextPagesHeader } from "./context-pages-header";
import { ContextPanelOpenChatButton, ContextPanelOpenChatMenuItem } from "./context-panel-chat-actions";
import { ContextPanelHeaderSlotProvider, createContextPanelHeaderSlot, useInContextPanelHeader } from "./context-panel-header-slot";
import type { ContextPanelHeaderSlot } from "./context-panel-header-slot";
import { ContextPanelRevealMenuItem } from "./context-panel-reveal-menu-item";
import type { ContextPanelRevealMenuItemProps } from "./context-panel-reveal-menu-item";
import { clampContextZoneSize, closedZoneSize, contextZoneSize, draggedTreeWidth } from "./context-panel-size";
import { ContextPanelContent } from "./context-sidebar-tab";
import { ContextZoneWindowButtons } from "./context-zone-window-buttons";
import { edgePress } from "./edge-press";
import { RAISED_SHADOW, WorkspacePanelEdge } from "./elevation";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { pinChatBeside } from "./motion/chat-pin";
import { expectChatGrowth } from "./motion/chat-width";
import { panelCloseMs, panelFade, panelFlight, REDUCED_FADE_MS } from "./motion/panel-spring";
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
import { PageRoot } from "../web/page/page-root";
import type { TabDragOut } from "./zone-drag";
import { scaled } from "./root-size";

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
  statusColumnWidth?: number;
  chatCovered?: boolean;
  leftZoneShown?: boolean;
  besideSidebar?: boolean;
  effectiveDirectory?: string;
  directoryKey?: string;
  layoutDirection?: "ltr" | "rtl";
  modeLabel?: string;
  modeIcon?: JSX.Element;
  headerToolbar?: JSX.Element;
  toolbarSlot?: ContextPanelHeaderSlot;
  retainedContent?: JSX.Element;
  keptContent?: JSX.Element;
  keepsBody?: boolean;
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
  onZoneRef?: (ref: ViewRef | null) => void;
  onPressInside?: () => void;
  onFocusInside?: () => void;
  onCardRef?: (ref: ViewRef | null) => void;
  onBodyShown?: (shown: boolean) => void;
  onHeaderDragOut?: (tab: ContextPanelTab) => TabDragOut | null;
  onCopyPath?: (path: string, relative: boolean) => void;
  fileReveal?: Pick<ContextPanelRevealMenuItemProps, "revealPath" | "isBrowserClient" | "foreignDisk">;
  onResizeEnd?: (size: number, mode: "zone" | "expanded-chat" | "file-tree") => void;
  testID?: string;
};

const HEADER_DRAG_DISTANCE = 8;
const CLOSE_SLACK_MS = 200;
const touch = platform.idiom === "phone" || platform.idiom === "pad";
const MULTI_INSTANCE_MODES = new Set(["file", "chat", "browser", "pr", "pages"]);
const staysMounted = (tab: ContextPanelTab | null | undefined) =>
  tab?.mode === "context" || tab?.mode === "pr" || tab?.mode === "notes" || (tab?.mode === "pages" && !tab.targetPath);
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
  const inPanelHeader = useInContextPanelHeader();
  return <ContextPanelContent inPanelHeader={inPanelHeader()} />;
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
    if ((tab.mode === "workflows" || tab.mode === "subagents") && !props.exposed && props.exposed !== undefined) return null;
    switch (tab.mode) {
      case "context":
        return props.retainedContent ?? <HeaderAwareContextContent />;
      case "pr":
        return props.retainedContent ?? (tab.targetPath
          ? <TrackerItemView url={tab.targetPath} panelDirectory={directory()} tabId={tab.id} />
          : <PullRequestPanelContent directory={directory()} />);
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
  const clampDrag = (value: number) => {
    const available = props.availableSize;
    if (treeOnly()) return draggedTreeWidth(value, available);
    return clampContextZoneSize(value, vertical(), available === undefined ? undefined : available - (expanded() ? 0 : props.statusColumnWidth ?? 0));
  };
  const liveSize = signal<number | null>(null);
  const size = () => {
    const live = liveSize();
    if (live !== null) return clampDrag(live);
    return contextZoneSize({
      vertical: vertical(),
      treeWidth: treeOnly() ? props.fileVisibility?.treeWidth ?? null : null,
      expanded: expanded(),
      size: props.size,
      available: props.availableSize,
      expandedChatSize: props.expandedChatSize,
    });
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const closedSize = () => props.variant ? 0 : closedZoneSize(zone());
  const startMargin = () => {
    if (center() || (zone() !== "right" && props.besideSidebar)) return 0;
    if (zone() === "left") return scaled(6);
    return zone() === "bottom" && props.leftZoneShown ? 0 : scaled(8);
  };
  const endMargin = () => scaled(zone() === "left" ? 8 : 6);
  let lastOpenSize = untracked(size);
  const cardSize = computed(() => {
    if (open()) lastOpenSize = size();
    return lastOpenSize;
  });
  const bodyWidth = () => vertical() ? undefined : Math.max(0, cardSize() - startMargin() - endMargin());
  const bodyHeight = () => vertical() && !center() ? Math.max(0, cardSize() - scaled(16)) : undefined;
  const visible = () => open() && props.exposed !== false;

  const layoutAnimations = select(useUIStore, (state) => state.layoutAnimations);
  const animated = () => layoutAnimations() && !center();
  const slides = () => animated() && !reduceMotion();
  const kept = signal(untracked(open));
  const cardLive = computed(() => open() || kept());
  effect(() => props.onBodyShown?.(cardLive()));
  const opened = signal(untracked(open));
  effect(() => {
    if (open()) opened.set(true);
    else if (!props.activeTab) opened.set(false);
  });
  const cardShown = computed(() => cardLive() || props.keepsBody === true || (opened() && staysMounted(props.activeTab)));
  const reducedFade = createMotion();
  const moving = signal(false);
  let movingTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(movingTimer));
  let zoneView: ViewRef | null = null;
  let shown = untracked(() => ({ open: open(), size: open() ? size() : closedSize(), covered: props.chatCovered, available: props.availableSize }));
  effect(() => {
    const next = { open: open(), size: open() ? size() : closedSize(), covered: props.chatCovered, available: props.availableSize };
    const dragging = liveSize() !== null;
    const previous = shown;
    shown = next;
    const toggled = next.open !== previous.open;
    if (!toggled && next.size === previous.size) return;
    const instant = dragging || next.covered !== previous.covered || (!toggled && next.available !== previous.available);
    const travel = Math.abs(next.size - previous.size);
    untracked(() => {
      if (!props.variant && !vertical() && !next.covered) {
        expectChatGrowth(previous.size - next.size, !instant && slides() ? panelCloseMs(travel) : 0);
      }
      if (!instant && slides()) {
        if (zone() === "right" && !vertical() && !rtl()) pinChatBeside(next.size - previous.size);
        zoneView?.animateLayout(panelFlight(travel));
        clearTimeout(movingTimer);
        moving.set(true);
        movingTimer = setTimeout(() => moving.set(false), panelCloseMs(travel) + CLOSE_SLACK_MS);
      }
      reducedFade.reset();
      if (toggled && next.open && !instant && animated() && reduceMotion()) {
        reducedFade.opacity.set(0);
        void reducedFade.play({ duration: REDUCED_FADE_MS, easing: "easeOut", ignoreReduceMotion: true, keyframes: { opacity: [0, 1] } });
      }
    });
  });
  effect(() => {
    if (open()) {
      kept.set(true);
      return;
    }
    const covered = props.chatCovered === true && vertical();
    const ms = untracked(() => slides() && !covered ? panelCloseMs(Math.abs(cardSize() - closedSize())) : 0);
    if (ms === 0) {
      kept.set(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => kept.set(false), ms + CLOSE_SLACK_MS);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  });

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
  const sinkFocused = signal(false);
  const sinkLeft = signal(false);
  const sinkTakesFocus = () => sinkFocused() || (open() && !sinkLeft());
  let previouslyOpen = false;
  effect(() => {
    const now = open();
    if (now && !previouslyOpen) focusSink?.focus();
    if (!now) {
      sinkLeft.set(false);
      stopFollowing();
      liveSize.set(null);
    }
    previouslyOpen = now;
  });

  const menu = signal<{ id: string; point: Point } | null>(null);
  let card: ViewRef | undefined;
  const cardRef = signal<ViewRef | null>(null);
  effect(() => {
    const shownCard = open() ? cardRef() : null;
    untracked(() => props.onCardRef?.(shownCard));
  });
  const openMenu = async (id: string, point: Point) => {
    const frame = await card?.measure();
    if (!frame || !open()) return;
    menu.set({ id, point: { x: point.x - frame.pagePosition.x, y: point.y - frame.pagePosition.y } });
  };
  const mode = () => props.activeTab?.mode;
  const modeLabel = () => {
    const current = mode();
    if (!current) return "";
    return props.modeLabel ?? (current && isPluginContextPanelMode(current)
      ? t("contextRail.surface.plugin")
      : translate(CONTEXT_SURFACES.find((surface) => surface.mode === current)?.labelKey ?? "contextPanel.mode.context"));
  };
  const multiInstance = computed(() => MULTI_INSTANCE_MODES.has(mode() ?? ""));
  const toolbar = props.toolbarSlot ?? createContextPanelHeaderSlot();
  const headerSlot = () => !multiInstance() && !props.headerToolbar ? toolbar : null;
  let headerDrag: TabDragOut | null = null;
  let bareHeaderPressed = false;
  const endHeaderDrag = (commit: boolean) => {
    const held = headerDrag;
    headerDrag = null;
    bareHeaderPressed = false;
    if (commit) held?.finish();
    else held?.cancel();
  };
  cleanup(() => endHeaderDrag(false));
  const headerPan = PanResponder.create({
    onMoveShouldSetPanResponder: (_event, gesture) => bareHeaderPressed && Math.hypot(gesture.dx, gesture.dy) >= HEADER_DRAG_DISTANCE,
    onPanResponderGrant: () => { headerDrag = props.activeTab ? props.onHeaderDragOut?.(props.activeTab) ?? null : null; },
    onPanResponderMove: (_event, gesture) => headerDrag?.move({ x: gesture.moveX, y: gesture.moveY }),
    onPanResponderRelease: () => endHeaderDrag(true),
    onPanResponderTerminate: () => endHeaderDrag(false),
  });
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
      ref={(ref) => { zoneView = ref; props.onZoneRef?.(ref); }}
      onTouchStartCapture={() => props.onPressInside?.()}
      onFocusIn={() => props.onFocusInside?.()}
      class={`relative min-h-0 shrink-0 ${zone() !== "right" && props.besideSidebar && !moving() ? "" : "overflow-hidden"} ${center() ? "w-full flex-1" : vertical() ? "w-full" : "h-full"}`}
      style={center() ? undefined : vertical()
        ? { height: open() ? size() : closedSize(), maxHeight: "100%" }
        : { width: open() ? size() : closedSize(), maxWidth: "100%" }}
    >
      <PageRoot surface="context">{() => <>
      <View class="absolute size-px opacity-0" ref={(ref) => { focusSink = ref; }} focusable={sinkTakesFocus()} onFocus={() => sinkFocused.set(true)} onBlur={() => { sinkFocused.set(false); sinkLeft.set(untracked(open)); }} />
      {open() && !center() ? (
        <View
          {...edgePress}
          testID={id("resize")}
          class={vertical() ? "absolute inset-x-0 top-1 z-50 h-2" : `absolute bottom-2 top-0 z-50 w-2 ${zone() === "right" ? "start-1" : "end-1"}`}
          style={{ cursor: vertical() ? "row-resize" : "col-resize" }}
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
            liveSize.set(finalSize);
            resize(finalSize);
            liveSize.set(null);
          }}
        />
      ) : null}
      {cardShown() ? (
        <View
          testID={id("card")}
          ref={(ref) => { card = ref; cardRef.set(ref); }}
          class={`relative z-10 mb-2 min-h-0 shrink-0 overflow-hidden rounded-[12px] bg-background ${RAISED_SHADOW} ${vertical() && !center() ? "mt-2" : "flex-1"} ${slides() ? "transition-opacity" : ""} ${cardLive() ? "" : "invisible"}`}
          style={{
            opacity: animated() && reduceMotion() ? reducedFade.opacity : Number(open()),
            ...(slides() ? panelFade(Math.abs(cardSize() - closedSize()), open()) : undefined),
            width: bodyWidth(),
            height: bodyHeight(),
            marginStart: startMargin(),
            pointerEvents: visible() ? undefined : "none",
          }}
          accessibilityElementsHidden={!visible()}
          disabled={!visible()}
        >
          <View
            testID={id("header")}
            class="min-h-10 flex-row items-stretch border-b border-border"
            {...(props.onHeaderDragOut && !touch ? headerPan.panHandlers : {})}
            onTouchStart={() => { bareHeaderPressed = false; }}
            onPressDown={props.onHeaderDragOut && !touch ? () => { bareHeaderPressed = true; } : undefined}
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
              <PanelBody {...props} open={open()} exposed={cardLive() && props.exposed !== false} />
              {props.keptContent}
            </ContextPanelHeaderSlotProvider>
          </View>
          <WorkspacePanelEdge />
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
                {props.activeTab ? <><ContextMenuSeparator /><ZoneMoveMenuItems testID={id("tab-menu-move")} mode={props.activeTab.mode} isContextWindow={Boolean(props.variant)} /></> : null}
              </ContextMenu>
            </View>
          ) : null}
        </View>
      ) : null}
      </>}</PageRoot>
    </View>
  );
}
