import { Clipboard, computed, effect, keymap, platform, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, Point, ViewRef } from "nsh";

import { PROJECT_ACTION_ICONS } from "@/lib/projectActions";
import { applyTerminalModifier, terminalControlCharacter, terminalSequenceForKey } from "@/lib/terminalInput";
import type { TerminalModifier as Modifier, TerminalQuickKey as QuickKey } from "@/lib/terminalInput";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { SpacePreparing } from "./space-preparing";
import { Spinner } from "./spinner";
import { TerminalTabRenameDialog } from "./terminal-tab-rename-dialog";
import { TerminalTabsBar } from "./terminal-tabs-bar";
import { TerminalViewport } from "./terminal-viewport";
import type { TerminalViewportProps } from "./terminal-viewport";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TabDragOutContext } from "./zone-drag";
import { ZoneMoveMenuItems } from "./zone-move-menu-items";
import { select } from "../state/bind";
import { t } from "../lib/i18n";

export type TerminalViewTab = {
  id: string;
  label: string;
  iconKey: string | null;
  kind: "terminal" | "project-action";
  running: boolean;
  mode?: string;
  terminalSessionId: string | null;
  isConnecting: boolean;
  previewUrl: string | null;
};

export type TerminalSelection = { text: string; startLine: number; endLine: number };

export type TerminalController = {
  focus: () => void;
  fit: () => void;
  getSelection: () => TerminalSelection | null;
  pasteClipboard: () => Promise<void>;
};

export type TerminalViewModel = {
  hasActiveContext: boolean;
  directory: string | null;
  spacePreparing: boolean;
  enableTabs: boolean;
  tabs: readonly TerminalViewTab[] | null;
  activeTabId: string | null;
  connectionError: string | null;
  fatalError: boolean;
  reconnectPending: boolean;
  unreachable: boolean;
  retryingConnection: boolean;
  restarting: boolean;
};

export type TerminalViewActions = {
  createTab: () => void;
  selectTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  reorderTab: (tabId: string, overTabId: string) => void;
  renameTab: (tabId: string, label: string) => void;
  restart: () => void;
  hardRestart: () => void;
  retryConnection: () => void;
  sendInput: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  provisionalSize: (cols: number, rows: number) => void;
  attachSelection: (selection: TerminalSelection, tab: TerminalViewTab) => boolean;
  openPreview: (url: string) => void;
};

export type TerminalViewDevice = { isTouchTerminal: boolean; isTablet?: boolean; hasTouchOnlyPointer: boolean; touchInput: boolean };

export type TerminalViewportSetup = Pick<TerminalViewportProps, "chunks" | "theme" | "monoFont" | "fontFamily" | "fontSize">
  & Partial<Omit<TerminalViewportProps, "chunks" | "theme" | "monoFont" | "fontFamily" | "fontSize">>;

export type TerminalViewProps = {
  visible?: boolean;
  directory?: string | null;
  onLastTabClosed?: () => void;
  model?: TerminalViewModel;
  actions?: TerminalViewActions;
  device?: TerminalViewDevice;
  inPanelHeader?: boolean;
  inContextWindow?: boolean;
  viewportBackground?: string;
  viewport?: (tabId: string) => TerminalViewportSetup;
  formatModifier?: (modifier: Modifier) => string;
  onTabContextMenu?: (tabId: string, point: Point) => void;
  testID?: string;
};

const EMPTY_MODEL: TerminalViewModel = {
  hasActiveContext: false,
  directory: null,
  spacePreparing: false,
  enableTabs: true,
  tabs: null,
  activeTabId: null,
  connectionError: null,
  fatalError: false,
  reconnectPending: false,
  unreachable: false,
  retryingConnection: false,
  restarting: false,
};

const DESKTOP: TerminalViewDevice = { isTouchTerminal: false, hasTouchOnlyPointer: false, touchInput: false };

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const resolveTabIconName = (iconKey: string | null): IconName => {
  const matched = PROJECT_ACTION_ICONS.find((entry) => entry.key === iconKey)?.Icon;
  return matched && isIconName(matched) ? matched : "terminal";
};

const QUICK_KEY_BINDINGS = {
  tab: "tab",
  enter: "enter",
  up: "arrow-up",
  down: "arrow-down",
  left: "arrow-left",
  right: "arrow-right",
  escape: "esc",
} as const satisfies Record<string, QuickKey>;

const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

const TABLET_LAYOUT_MIN_SHORT_SIDE = 600;

export function TerminalView(props: TerminalViewProps) {
  const model = () => props.model ?? EMPTY_MODEL;
  const device = () => props.device ?? DESKTOP;
  const showDesktopQuickKeys = select(useUIStore, (state) => state.showTerminalQuickKeysOnDesktop);
  const showQuickKeys = () => device().isTouchTerminal || showDesktopQuickKeys();
  const activeModifier = signal<Modifier | null>(null);
  const renamingTabId = signal<string | null>(null);
  const tabMenu = signal<{ id: string; point: Point } | null>(null);
  const inZone = TabDragOutContext() !== null;
  let header: ViewRef | undefined;
  const opened = signal(untracked(() => props.visible ?? false));
  const controllers = new Map<string, TerminalController>();
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const tabsDevice = () => {
    const { width, height } = windowSize();
    return {
      isMobile: device().isTouchTerminal && !device().isTablet,
      isTablet: device().isTablet === true,
      screenWidth: width,
      tabletLayout: platform.idiom === "pad" || Math.min(width, height) >= TABLET_LAYOUT_MIN_SHORT_SIDE,
    };
  };

  const phoneSheet = () => {
    const current = tabsDevice();
    return current.isMobile && !current.tabletLayout;
  };

  const isVisible = () => props.visible ?? false;
  effect(() => {
    if (isVisible()) opened.set(true);
  });

  const tabs = () => model().tabs ?? [];
  const activeTabId = () => {
    const current = model();
    if (!current.tabs) return null;
    if (current.enableTabs) return current.activeTabId ?? current.tabs[0]?.id ?? null;
    return current.tabs[0]?.id ?? null;
  };
  const activeTab = () => tabs().find((tab) => tab.id === activeTabId()) ?? tabs()[0];
  const terminalSessionId = () => activeTab()?.terminalSessionId ?? null;
  const controller = () => {
    const id = activeTabId();
    return id ? controllers.get(id) : undefined;
  };
  const focusController = () => {
    if (device().touchInput) return;
    controller()?.focus();
  };

  effect(() => {
    if ((!showQuickKeys() || !terminalSessionId()) && untracked(activeModifier) !== null) activeModifier.set(null);
  });

  const sendInput = (data: string) => {
    const current = model();
    if (!data || current.reconnectPending) return;
    const modifier = untracked(activeModifier);
    const payload = modifier ? applyTerminalModifier(data, modifier) : data;
    if (!terminalSessionId()) return;
    props.actions?.sendInput(payload);
    if (modifier) {
      activeModifier.set(null);
      focusController();
    }
  };

  const pressQuickKey = (key: QuickKey) => {
    const sequence = terminalSequenceForKey(key, untracked(activeModifier));
    if (!sequence) return;
    const current = model();
    if (!current.reconnectPending && terminalSessionId()) props.actions?.sendInput(sequence);
    activeModifier.set(null);
    focusController();
  };

  const toggleModifier = (modifier: Modifier) => {
    activeModifier.set(untracked(activeModifier) === modifier ? null : modifier);
    focusController();
  };

  effect(() => {
    const modifier = activeModifier();
    if (!showQuickKeys() || !modifier || !terminalSessionId()) return;
    const bindings: Record<string, () => void> = {};
    for (const [keystroke, key] of Object.entries(QUICK_KEY_BINDINGS)) bindings[keystroke] = () => pressQuickKey(key);
    if (modifier === "ctrl") {
      for (const letter of LETTERS) {
        bindings[letter] = () => {
          const code = terminalControlCharacter(letter.toUpperCase());
          if (!code) return;
          if (!untracked(model).reconnectPending && terminalSessionId()) props.actions?.sendInput(code);
          activeModifier.set(null);
          focusController();
        };
      }
    }
    return keymap.bind(bindings, { when: "always" });
  });

  const copySelection = () => {
    const selection = controller()?.getSelection();
    if (!selection?.text) return;
    void Clipboard.writeText(selection.text).then((result) => {
      if (result === "failed") toast.error(t("terminalView.toast.copyFailed"));
      else toast.success(t("terminalView.toast.selectionCopied"));
    });
  };

  const attachSelection = () => {
    const selection = controller()?.getSelection();
    const tab = activeTab();
    if (!selection || !tab || !props.actions) return;
    if (!props.actions.attachSelection(selection, tab) && selection.text.trim()) toast.error(t("inlineComment.toast.noRoom"));
  };

  const openTabMenu = async (id: string, point: Point) => {
    const frame = await header?.measure();
    if (!frame) return;
    tabMenu.set({ id, point: { x: point.x - frame.pagePosition.x, y: point.y - frame.pagePosition.y } });
  };

  const tabContextMenu = () => {
    const current = tabMenu();
    const tab = current ? tabs().find((entry) => entry.id === current.id) : undefined;
    if (!current || !tab) return null;
    return (
      <View class="absolute size-0" style={{ left: current.point.x, top: current.point.y }}>
        <ContextMenu testID={partID("tab-menu")} trigger={<View />} open popupClass="w-52" onOpenChange={(open) => { if (!open) tabMenu.set(null); }}>
          {tab.kind === "terminal" ? (
            <ContextMenuItem testID={partID("tab-menu-rename")} accessibilityLabel={t("terminalView.tabs.menu.rename")} onSelect={() => renamingTabId.set(tab.id)}>
              <Icon name="edit" class="me-2 size-4 text-muted-foreground" />
              <Text class="shrink">{t("terminalView.tabs.menu.rename")}</Text>
            </ContextMenuItem>
          ) : null}
          <ContextMenuItem testID={partID("tab-menu-close")} accessibilityLabel={t("terminalView.tabs.closeTabTitle")} onSelect={() => props.actions?.closeTab(tab.id)}>
            <Icon name="close" class="me-2 size-4 text-muted-foreground" />
            <Text class="shrink">{t("terminalView.tabs.closeTabTitle")}</Text>
          </ContextMenuItem>
          {inZone ? (
            <>
              <ContextMenuSeparator />
              <ZoneMoveMenuItems mode="terminal" isContextWindow={props.inContextWindow} testID={partID("tab-menu-move")} />
            </>
          ) : null}
        </ContextMenu>
      </View>
    );
  };

  const headerButton = (options: { id: string; label: string; icon: IconName; disabled?: boolean; onPress: () => void }) => (
    <Tooltip testID={partID(`${options.id}-tooltip`)} content={options.label} side="bottom">
      <Button
        testID={partID(options.id)}
        size="xs"
        variant="ghost"
        class="h-7 w-7 p-0"
        disabled={options.disabled}
        accessibilityLabel={options.label}
        onPress={options.onPress}
      >
        <Icon name={options.icon} class="h-4 w-4" />
      </Button>
    </Tooltip>
  );

  const tabsHeader = () => {
    const current = model();
    const touch = device().isTouchTerminal;
    const active = activeTab();
    const previewUrl = active?.previewUrl ?? null;
    return (
      <ContextPanelHeaderToolbar>
        <View
          testID={partID("header")}
          ref={(node) => { header = node; }}
          class={`relative min-w-0 flex-row items-center gap-2 text-[12px] ${props.inPanelHeader ? "flex-1 pe-1" : `shrink-0 bg-surface-background ${touch ? "px-4 py-1.5" : "ps-4 pe-2.5 py-1"}`}`}
        >
          <TerminalTabsBar
            testID={partID("tabs")}
            tabs={tabs().map((tab) => ({
              id: tab.id,
              label: tab.label,
              title: tab.label,
              closeLabel: t("terminalView.tabs.closeTabTitle"),
              renamable: tab.kind === "terminal",
              icon: () => tab.kind === "project-action" && tab.running ? <Spinner class="h-4 w-4 text-muted-foreground" /> : <Icon name={resolveTabIconName(tab.iconKey)} class="h-4 w-4" />,
            }))}
            activeId={activeTabId()}
            inPanelHeader={props.inPanelHeader ?? false}
            onSelect={(id: string) => props.actions?.selectTab(id)}
            onClose={(id: string) => props.actions?.closeTab(id)}
            onReorder={(id: string, over: string) => props.actions?.reorderTab(id, over)}
            onRename={(id: string) => renamingTabId.set(id)}
            onCreate={() => props.actions?.createTab()}
            onTabContextMenu={props.onTabContextMenu ?? ((id: string, point: Point) => void openTabMenu(id, point))}
            device={tabsDevice()}
          />
          <View class="shrink-0 flex-row items-center gap-1">
            {headerButton({
              id: "restart",
              label: t("terminalView.actions.restart"),
              icon: "restart",
              disabled: current.restarting || active?.kind === "project-action" || active?.mode === "command",
              onPress: () => props.actions?.restart(),
            })}
            {headerButton({ id: "attach", label: t("terminalView.actions.attachSelection"), icon: "attachment-2", onPress: attachSelection })}
            {headerButton({ id: "copy", label: t("terminalView.actions.copySelection"), icon: "file-copy", onPress: copySelection })}
            {device().touchInput
              ? headerButton({ id: "paste", label: t("terminalView.actions.paste"), icon: "clipboard", onPress: () => void controller()?.pasteClipboard() })
              : null}
            {previewUrl ? (
              <Tooltip testID={partID("preview-tooltip")} content={t("terminalView.preview.openTitle")} side="bottom" triggerClass="shrink-0">
                <Button
                  testID={partID("preview")}
                  size="xs"
                  variant="outline"
                  class="h-6 shrink-0 gap-1 px-2"
                  accessibilityLabel={t("terminalView.preview.openTitle")}
                  onPress={() => props.actions?.openPreview(previewUrl)}
                >
                  <Icon name="global" class="size-4 shrink-0" />
                  <Text class="whitespace-nowrap">{t("terminalView.preview.open")}</Text>
                </Button>
              </Tooltip>
            ) : null}
          </View>
          {tabContextMenu()}
        </View>
      </ContextPanelHeaderToolbar>
    );
  };

  const quickKey = (options: {
    id: string;
    tooltip: string;
    label: string;
    variant?: "outline" | "chip";
    pressed?: boolean;
    icon?: IconName;
    text?: string;
    class?: string;
    onPress: () => void;
  }) => {
    const touch = device().isTouchTerminal;
    const disabled = !terminalSessionId() || (activeTab()?.isConnecting ?? false) || model().restarting || model().reconnectPending;
    const button = (
      <Button
        testID={partID(`key-${options.id}`)}
        size={touch ? "lg" : "xs"}
        variant={options.variant ?? "outline"}
        pressed={options.pressed}
        disabled={disabled}
        accessibilityLabel={options.label}
        class={options.class}
        onPress={options.onPress}
      >
        {options.icon ? <Icon name={options.icon} class="h-4 w-4" /> : <Text class={`${touch && options.id === "esc" ? "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" : "text-[12px] leading-[16px]"} font-medium`}>{options.text ?? ""}</Text>}
      </Button>
    );
    return touch || device().hasTouchOnlyPointer ? button : (
      <Tooltip content={options.tooltip} side="top">
        {button}
      </Tooltip>
    );
  };

  const modifierText = (modifier: Modifier) => (props.formatModifier ? props.formatModifier(modifier) : modifier.toUpperCase());

  const modifierTooltip = (modifier: Modifier, name: string) =>
    activeModifier() === modifier
      ? t("contextTooltips.terminalBrowser.quickKeys.releaseModifier", { key: name })
      : t("contextTooltips.terminalBrowser.quickKeys.holdModifier", { key: name });

  const quickKeys = () => {
    const touch = device().isTouchTerminal;
    const iconClass = touch ? "w-10 p-0" : "w-9 p-0";
    const modifierClass = touch ? "px-3" : "px-2";
    return (
      <>
        {quickKey({ id: "esc", tooltip: t("contextTooltips.terminalBrowser.quickKeys.escape"), label: t("terminalView.quickKeys.escape"), text: t("terminalView.quickKeys.escape"), onPress: () => pressQuickKey("esc") })}
        {quickKey({ id: "tab", tooltip: t("terminalView.quickKeys.tabAria"), label: t("terminalView.quickKeys.tabAria"), icon: "arrow-right", class: iconClass, onPress: () => pressQuickKey("tab") })}
        {quickKey({
          id: "ctrl",
          tooltip: modifierTooltip("ctrl", t("terminalView.quickKeys.controlLabel")),
          label: t("terminalView.quickKeys.controlModifierAria"),
          variant: "chip",
          pressed: activeModifier() === "ctrl",
          text: modifierText("ctrl"),
          class: modifierClass,
          onPress: () => toggleModifier("ctrl"),
        })}
        {quickKey({
          id: "alt",
          tooltip: modifierTooltip("alt", t("terminalView.quickKeys.altLabel")),
          label: t("terminalView.quickKeys.altModifierAria"),
          variant: "chip",
          pressed: activeModifier() === "alt",
          text: modifierText("alt"),
          class: modifierClass,
          onPress: () => toggleModifier("alt"),
        })}
        {quickKey({ id: "up", tooltip: t("terminalView.quickKeys.arrowUpAria"), label: t("terminalView.quickKeys.arrowUpAria"), icon: "arrow-up", class: iconClass, onPress: () => pressQuickKey("arrow-up") })}
        {quickKey({ id: "left", tooltip: t("terminalView.quickKeys.arrowLeftAria"), label: t("terminalView.quickKeys.arrowLeftAria"), icon: "arrow-left", class: iconClass, onPress: () => pressQuickKey("arrow-left") })}
        {quickKey({ id: "down", tooltip: t("terminalView.quickKeys.arrowDownAria"), label: t("terminalView.quickKeys.arrowDownAria"), icon: "arrow-down", class: iconClass, onPress: () => pressQuickKey("arrow-down") })}
        {quickKey({ id: "right", tooltip: t("terminalView.quickKeys.arrowRightAria"), label: t("terminalView.quickKeys.arrowRightAria"), icon: "arrow-right", class: iconClass, onPress: () => pressQuickKey("arrow-right") })}
        {quickKey({ id: "enter", tooltip: t("terminalView.quickKeys.enterAria"), label: t("terminalView.quickKeys.enterAria"), icon: "arrow-go-back", class: iconClass, onPress: () => pressQuickKey("enter") })}
      </>
    );
  };

  const viewportTabs = () => {
    if (!opened()) return [];
    const current = model();
    const ids = current.enableTabs ? tabs().map((tab) => tab.id) : activeTabId() ? [activeTabId() ?? ""] : [];
    return ids.map((id) => ({ id, sessionKey: `${current.directory ?? ""}::${id}` }));
  };

  const viewport = (tabId: string, sessionKey: string) => {
    const active = () => tabId === activeTabId();
    const setup = untracked(() => props.viewport?.(tabId));
    return (
      <View testID={partID(`viewport-${tabId}`)} class={`h-full w-full ${active() ? "" : "hidden"}`}>
        {setup ? <TerminalViewport
          {...setup}
          testID={active() ? partID("active") : undefined}
          ref={(next: TerminalController | null) => {
            if (next) controllers.set(tabId, next);
            else controllers.delete(tabId);
          }}
          sessionKey={sessionKey}
          onInput={sendInput}
          onResize={(cols: number, rows: number) => props.actions?.resize(cols, rows)}
          onProvisionalSize={(cols: number, rows: number) => props.actions?.provisionalSize(cols, rows)}
          onAttachSelection={attachSelection}
          enableTouchScroll={device().touchInput}
          autoFocus={isVisible() && active()}
          isVisible={isVisible() && active()}
        /> : null}
      </View>
    );
  };

  const noContext = () => {
    return (
      <View testID={props.testID} class="h-full items-center justify-center p-4">
        <Text testID={partID("select-session")} class="text-center text-[14px] leading-[20px] text-muted-foreground">
          {t("terminalView.empty.selectSession")}
        </Text>
      </View>
    );
  };

  const noDirectory = () => {
    return (
      <View testID={props.testID} class="h-full flex-col items-center justify-center gap-2 p-4">
        <Text class="text-center text-[14px] leading-[20px] text-muted-foreground">{t("terminalView.empty.noWorkingDirectoryForSession")}</Text>
        <View
          testID={partID("retry")}
          role="button"
          focusable
          accessibilityLabel={t("terminalView.actions.retry")}
          onPress={() => props.actions?.restart()}
          class="rounded-lg bg-primary px-3 py-1.5 hover:bg-primary/90"
        >
          <Text class="text-[12px] leading-[16px] font-medium text-primary-foreground">{t("terminalView.actions.retry")}</Text>
        </View>
      </View>
    );
  };

  const screen = () => {
    const touch = () => device().isTouchTerminal;
    const renaming = () => renamingTabId() ? tabs().find((tab) => tab.id === renamingTabId()) : undefined;
    return (
      <View testID={props.testID} class="h-full flex-col overflow-hidden bg-surface-background">
        <TerminalTabRenameDialog
          testID={partID("rename")}
          bottomSheet={phoneSheet()}
          currentLabel={renaming()?.label ?? null}
          onRename={(label: string) => {
            const id = untracked(renamingTabId);
            if (id) props.actions?.renameTab(id, label);
          }}
          onClose={() => renamingTabId.set(null)}
        />
        {model().enableTabs && model().tabs ? tabsHeader() : null}
        {!touch() && showQuickKeys() ? (
          <View testID={partID("quick-keys")} class="shrink-0 bg-surface-background pb-1 ps-4 pe-2.5 pt-1">
            <View class="flex-row flex-wrap items-center gap-1" style={{ direction: "ltr" }}>
              {quickKeys()}
            </View>
          </View>
        ) : null}
        <View testID={partID("surface")} class="relative flex-1 overflow-hidden bg-surface-background"
          style={{ direction: "ltr", backgroundColor: props.viewportBackground }}>
          <View class="h-full w-full ps-4 pe-1.5 pt-3 pb-4">
            <Each of={viewportTabs()} key={(tab) => tab.sessionKey}>{(tab) => {
              const { id, sessionKey } = untracked(tab);
              return viewport(id, sessionKey);
            }}</Each>
          </View>
          {model().reconnectPending && terminalSessionId() !== null && model().unreachable ? (
            <View testID={partID("unreachable")} class="absolute inset-0 items-center justify-center bg-surface-background px-6"
              style={{ backgroundColor: props.viewportBackground }}>
              <View class="max-w-sm items-center">
                <Text role="alert" class="text-center text-[13.5px] leading-[20px] font-medium text-status-error">
                  {t("terminalView.error.cannotConnect")}
                </Text>
                <Button
                  testID={partID("try-again")}
                  variant="outline"
                  size="sm"
                  class="mt-4"
                  disabled={model().retryingConnection}
                  onPress={() => props.actions?.retryConnection()}
                  label={t("terminalView.actions.tryAgain")}
                />
              </View>
            </View>
          ) : null}
          {!model().reconnectPending && model().connectionError ? (
            <View testID={partID("error")} class="absolute inset-x-0 bottom-0 flex-row items-center justify-between gap-2 bg-status-error-background px-3 py-2">
              <Text class="text-[12px] leading-[16px] text-status-error-text">{model().connectionError}</Text>
              {model().fatalError && touch() ? (
                <Tooltip content={t("terminalView.actions.hardRestartTitle")} side="top">
                  <Button
                    testID={partID("hard-restart")}
                    size="sm"
                    variant="secondary"
                    class="h-6 px-2 py-0"
                    disabled={model().restarting}
                    onPress={() => props.actions?.hardRestart()}
                    label={t("terminalView.actions.hardRestart")}
                  />
                </Tooltip>
              ) : null}
            </View>
          ) : null}
        </View>
        {touch() && showQuickKeys() ? (
          <View testID={partID("quick-keys")} class="shrink-0 border-t border-edge-muted bg-surface-background pt-1.5 pb-1.5">
            <Scroll testID={partID("quick-keys-scroll")} horizontal scrollbar={false} style={{ direction: "ltr" }}>
              <View class="flex-row items-center gap-1.5 px-2">
                {quickKeys()}
              </View>
            </Scroll>
          </View>
        ) : null}
      </View>
    );
  };

  const mode = computed(() => {
    const current = model();
    if (!current.hasActiveContext) return "no-context";
    if (current.directory) return "screen";
    return current.spacePreparing ? "preparing" : "no-directory";
  });
  return () => {
    switch (mode()) {
      case "no-context": return untracked(noContext);
      case "preparing": return <SpacePreparing />;
      case "no-directory": return untracked(noDirectory);
      case "screen": return untracked(screen);
    }
  };
}
