import { cleanup, effect, keymap, signal, Text, View, windowSize } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Menu, MenuItem } from "nsh/base";

import type { SwitcherItem } from "@/components/session/sidebar/shell/useSwitcherItems";
import type { SessionNode } from "@/components/session/sidebar/types";
import { refreshGlobalSessions, refreshRecentGlobalSessions, resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { waitingBlink } from "./clock";
import {
  DROPDOWN_MENU_POPUP_CLASS,
  DROPDOWN_MENU_POPUP_ENDING_CLASS,
  DROPDOWN_MENU_POPUP_STARTING_CLASS,
} from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS, nextNavigableItem } from "./dropdown-menu/dropdown-navigation";
import type { DropdownNavigationKey } from "./dropdown-menu/dropdown-navigation";
import { menuTriggerClass } from "./dropdown-menu/menu-held-area";
import { MenuTooltipScope, useMenuWindowDismiss } from "./dropdown-menu/menu-window-dismiss";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SessionActivityIndicator } from "./session-activity-indicator";

type SwitcherVariant = "default" | "compact";
type Activity = "running" | "workflow" | "subagent" | "shell" | "image" | "pullRequest" | "extensionWait";
type Row = { node: ViewRef; level: number; disabled: () => boolean };

const NEW_SESSION = "new-session";
const LABEL = "truncate text-[13.5px] leading-[16.875px] font-normal";
const ITEM = "relative w-full flex-row gap-2 rounded-[9px] py-1.5 pe-2";
const HIGHLIGHT = "hover:bg-interactive-hover focus:bg-interactive-hover";
const SELECTION = "bg-interactive-selection hover:bg-interactive-selection focus:bg-interactive-selection";
const NO_ITEMS: readonly SwitcherItem[] = [];

export type SessionSwitcherStatus = {
  activity?: Activity | null;
  unread?: boolean;
  markedUnread?: boolean;
};

export type SessionSwitcherSources = {
  items: readonly SwitcherItem[];
  statusById?: ReadonlyMap<string, SessionSwitcherStatus>;
  timeLabelById?: ReadonlyMap<string, string>;
  currentSessionAncestorIds?: readonly string[] | null;
};

export type SessionSwitcherDropdownProps = {
  children: JSX.Element;
  variant?: SwitcherVariant;
  scopeProjectId?: string | null;
  align?: "start" | "center" | "end";
  recentOnly?: boolean;
  sources?: SessionSwitcherSources;
  triggerDisabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  currentSessionId?: string | null;
  onSelectSession?: (sessionId: string, directory: string | null) => void;
  testID?: string;
};

export function SessionSwitcherDropdown(props: SessionSwitcherDropdownProps) {
  const storeOpen = select(useUIStore, (state) => state.isSessionDropdownOpen);
  const isOpen = () => props.open ?? storeOpen();
  const setOpen = (open: boolean) => {
    if (props.open !== undefined) {
      if (props.open !== open) props.onOpenChange?.(open);
      return;
    }
    if (useUIStore.getState().isSessionDropdownOpen !== open) useUIStore.getState().setSessionDropdownOpen(open);
  };
  const tooltipScope = useMenuWindowDismiss(isOpen, () => setOpen(false));
  return (
    <Menu
      class={menuTriggerClass()}
      open={isOpen()}
      onOpenChange={({ open }) => { if (!open || !props.triggerDisabled) setOpen(open); }}
      align={props.align ?? "start"}
      offset={6}
      margin={8}
      presentation="popover"
      popupClass={cx(DROPDOWN_MENU_POPUP_CLASS, "overflow-hidden")}
      popupStyle={{
        width: props.variant === "compact" ? 280 : 360,
        maxWidth: Math.max(0, windowSize().width - 32),
        minWidth: 0,
      }}
      popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
      popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      trigger={props.children}
    >
      <MenuTooltipScope.Provider value={tooltipScope}>
        {isOpen() ? <SwitcherContent {...props} close={() => setOpen(false)} /> : null}
      </MenuTooltipScope.Provider>
    </Menu>
  );
}

function SwitcherContent(props: SessionSwitcherDropdownProps & { close: () => void }) {
  const storeSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const currentSessionId = () => (props.currentSessionId !== undefined ? props.currentSessionId : storeSessionId());
  const storeDraftOpen = select(useSessionUIStore, (state) => state.newSessionDraft.open === true);
  const draftOpen = () => props.currentSessionId === undefined && storeDraftOpen();
  const pick = (session: SessionNode["session"]) => {
    const directory = resolveGlobalSessionDirectory(session) ?? null;
    if (props.onSelectSession) props.onSelectSession(session.id, directory);
    else useSessionUIStore.getState().setCurrentSession(session.id, directory);
  };
  const expanded = signal<ReadonlySet<string>>(new Set());
  const rows = new Map<string, Row>();
  let focused: string | null = null;
  let initialFocusComplete = false;
  const items = () => props.sources?.items ?? NO_ITEMS;
  const idOf = (id: string) => props.testID && `${props.testID}-${id}`;
  const revealFocus = (row: Row) => {
    row.node.focus();
    row.node.reveal({ vertical: "nearest", animated: false });
  };

  effect(() => {
    void (props.recentOnly ? refreshRecentGlobalSessions() : refreshGlobalSessions());
  });

  effect(() => {
    if (initialFocusComplete) return;
    const id = draftOpen() ? NEW_SESSION : currentSessionId();
    const ancestors = id === NEW_SESSION ? [] : props.sources?.currentSessionAncestorIds;
    if (!id) return;
    const opened = expanded();
    if (ancestors?.some((parent) => !opened.has(parent))) {
      expanded.set(new Set([...opened, ...ancestors]));
      return;
    }
    const visible = items();
    if (id !== NEW_SESSION && !ancestors && !visible.some(({ node }) => node.session.id === id)) return;
    const frame = requestAnimationFrame(() => {
      const row = rows.get(id);
      if (!row) return;
      revealFocus(row);
      initialFocusComplete = true;
    });
    return () => cancelAnimationFrame(frame);
  });

  const move = (key: DropdownNavigationKey) => {
    const ordered: Row[] = [];
    const add = (id: string) => {
      const row = rows.get(id);
      if (row) ordered.push(row);
    };
    const visit = (node: SessionNode) => {
      add(node.session.id);
      if (expanded().has(node.session.id)) node.children.forEach(visit);
    };
    add(NEW_SESSION);
    items().forEach(({ node }) => visit(node));
    const row = nextNavigableItem(ordered, focused ? rows.get(focused) ?? null : null, key, 0);
    if (row) revealFocus(row);
  };
  cleanup(keymap.bind(Object.fromEntries(
    Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [key, () => move(direction)]),
  ), { when: "always" }));

  const toggle = (id: string) => {
    const next = new Set(expanded());
    if (!next.delete(id)) next.add(id);
    expanded.set(next);
  };
  const itemFocus = (id: string) => {
    let registered: Row | undefined;
    cleanup(() => {
      if (rows.get(id) === registered) rows.delete(id);
    });
    return {
      ref: (node: ViewRef) => {
        registered = { node, level: 0, disabled: () => false };
        rows.set(id, registered);
      },
      enter: () => { focused = id; },
      leave: () => { if (focused === id) focused = null; },
    };
  };
  const newFocus = itemFocus(NEW_SESSION);

  return (
    <ScrollableOverlay frameTestID={idOf("content")} class={`max-h-[${windowSize().height * 0.6}px]`} fillContainer={false} disableHorizontal>
      <View class="gap-0.5">
        <View onFocusIn={newFocus.enter} onFocusOut={newFocus.leave}>
          <MenuItem
            ref={newFocus.ref}
            testID={idOf(NEW_SESSION)}
            accessibilityLabel={t("sessions.sidebar.header.actions.newSession")}
            onSelect={() => {
              props.close();
              useSessionUIStore.getState().openNewSessionDraft();
            }}
            class={cx(ITEM, HIGHLIGHT, "items-center ps-2")}
          >
            <Icon name="chat-new" class="h-4 w-4 shrink-0 text-muted-foreground" />
            <Text class={cx(LABEL, "text-surface-elevated-foreground")}>{t("sessions.sidebar.header.actions.newSession")}</Text>
          </MenuItem>
        </View>
        {items().length === 0 ? (
          <View testID={idOf("empty")} class="px-3 py-4">
            <Text class="text-center text-[12.5px] leading-[18px] text-muted-foreground">{t("sessions.switcher.empty")}</Text>
          </View>
        ) : items().map(({ node, secondaryMeta }) => (
          <SwitcherNode
            node={node}
            secondaryMeta={secondaryMeta}
            depth={0}
            variant={props.variant ?? "default"}
            sources={props.sources}
            expanded={expanded}
            toggle={toggle}
            close={props.close}
            pick={pick}
            currentSessionId={currentSessionId}
            idOf={idOf}
            itemFocus={itemFocus}
          />
        ))}
      </View>
    </ScrollableOverlay>
  );
}

type NodeProps = {
  node: SessionNode;
  secondaryMeta: SwitcherItem["secondaryMeta"];
  depth: number;
  variant: SwitcherVariant;
  sources?: SessionSwitcherSources;
  expanded: () => ReadonlySet<string>;
  toggle: (id: string) => void;
  close: () => void;
  pick: (session: SessionNode["session"]) => void;
  currentSessionId: () => string | null;
  idOf: (id: string) => string | undefined;
  itemFocus: (id: string) => { ref: (node: ViewRef) => void; enter: () => void; leave: () => void };
};

function SwitcherNode(props: NodeProps) {
  return (
    <>
      <SwitcherRow {...props} />
      {props.expanded().has(props.node.session.id) ? props.node.children.map((node) => (
        <SwitcherNode {...props} node={node} depth={props.depth + 1} />
      )) : null}
    </>
  );
}

function SwitcherRow(props: NodeProps) {
  const session = () => props.node.session;
  const id = () => session().id;
  const active = () => props.currentSessionId() === id();
  const hasChildren = () => props.node.children.length > 0;
  const status = () => props.sources?.statusById?.get(id());
  const blink = waitingBlink(() => Boolean(status()?.activity));
  const activity = () => status()?.activity ?? (status()?.unread && (!active() || status()?.markedUnread) ? "unread" : null);
  const title = () => session().title?.trim() || t("sessions.sidebar.session.untitled");
  const age = () => props.sources?.timeLabelById?.get(id()) ?? t("common.relative.minutesAgoCompact", { count: 1 });
  const project = () => props.secondaryMeta?.projectLabel?.trim() || null;
  const branch = () => {
    const value = props.secondaryMeta?.branchLabel?.trim();
    return value && value !== "HEAD" ? value : null;
  };
  const expanded = () => props.expanded().has(id());
  const foldLabel = () => expanded() ? t("sessions.sidebar.session.subsessions.collapse") : t("sessions.sidebar.session.subsessions.expand");
  const compact = () => props.variant === "compact";
  const titleColor = () => active() ? "text-interactive-selection-foreground" : "text-surface-elevated-foreground";
  const focus = props.itemFocus(id());
  const expander = (size: string) => (
    <View
      testID={props.idOf(`${id()}-expand`)}
      role="button"
      focusable={false}
      accessibilityLabel={foldLabel()}
      onPress={() => props.toggle(id())}
      class={cx(
        "shrink-0 items-center justify-center rounded text-muted-foreground",
        active() ? "hover:text-interactive-selection-foreground" : "hover:text-surface-elevated-foreground",
        size,
      )}
    >
      <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class={size} />
    </View>
  );
  return (
    <View onFocusIn={focus.enter} onFocusOut={focus.leave}>
      <MenuItem
        ref={focus.ref}
        testID={props.idOf(id())}
        accessibilityLabel={[
          compact() && hasChildren() && foldLabel(),
          title(),
          !compact() && hasChildren() && foldLabel(),
          !compact() && age(),
          !compact() && project(),
          !compact() && branch(),
          compact() && age(),
        ].filter(Boolean).join(" ")}
        onSelect={() => {
          if (!active()) props.pick(session());
          props.close();
        }}
        class={cx(ITEM, "items-start", active() ? SELECTION : HIGHLIGHT)}
        style={{ paddingStart: 8 + props.depth * 12 }}
      >
        <View class="min-w-0 flex-1 flex-col gap-0.5">
          <View class="min-w-0 flex-row items-center gap-1.5">
            {compact() && hasChildren() ? expander("h-3.5 w-3.5") : null}
            <Text class={cx(LABEL, titleColor())} style={{ writingDirection: "auto", textAlign: "start" }}>{title()}</Text>
          </View>
          {!compact() ? (
            <View class="min-w-0 flex-row items-center gap-1.5 overflow-hidden text-[11.475px] leading-[14.34375px] text-muted-foreground">
              {hasChildren() ? expander("h-3 w-3") : null}
              <Text class="shrink-0">{age()}</Text>
              {project() ? <Text class="truncate">{project()}</Text> : null}
              {branch() ? (
                <View class="min-w-0 flex-row items-center gap-0.5">
                  <Icon name="git-branch" class="h-3 w-3 shrink-0 text-muted-foreground" />
                  <Text class="truncate">{branch()}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        {activity() ? (
          <View testID={props.idOf(`${id()}-activity`)} class="h-3 w-3 shrink-0 items-center justify-center self-center">
            <SessionActivityIndicator state={activity() ?? "unread"} runningClassName={cx("h-2 w-2", blink() && "opacity-40")} />
          </View>
        ) : null}
        {compact() ? <Text class="shrink-0 self-center text-[12px] leading-[17px] tabular-nums text-muted-foreground">{age()}</Text> : null}
      </MenuItem>
    </View>
  );
}
