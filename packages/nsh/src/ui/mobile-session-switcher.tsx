import { effect, Overlay, safeAreaInsets, signal, Text, View, windowSize } from "nsh";
import type { Accessor, Point, Size, ViewRef } from "nsh";
import type { SwitcherItem } from "@/components/session/sidebar/shell/useSwitcherItems";
import type { Session } from "@/lib/opencode/model";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { SessionActivityDuration } from "./session-activity-duration";
import { SessionActivityIndicator } from "./session-activity-indicator";

const TABLET_POPOVER_WIDTH = 380;
const EXIT_MS = 140;
const HEADER_HEIGHT = 56;
const PANEL_GAP = 8;
const PHONE_INSET = 12;
const POPOVER_EDGE = 8;

export type SwitcherRowState = {
  unread: boolean;
  markedUnread: boolean;
  turnActivity: "running" | "workflow" | "subagent" | "shell" | "image" | "pullRequest" | "extensionWait" | null;
  hasActivityDuration: boolean;
};

const IDLE_ROW: SwitcherRowState = { unread: false, markedUnread: false, turnActivity: null, hasActivityDuration: false };

export type MobileSessionSwitcherProps = {
  open: boolean;
  onClose: () => void;
  anchorRef?: Accessor<ViewRef | null>;
  items?: readonly SwitcherItem[];
  isTabletLayout?: boolean;
  anchorLeft?: number | null;
  rowState?: (sessionId: string, active: boolean) => SwitcherRowState;
  useRowState?: (sessionId: string, active: Accessor<boolean>) => Accessor<SwitcherRowState>;
  timeLabel?: (session: Session) => string;
  onShown?: () => void;
  testID?: string;
};

function SwitcherRow(props: {
  session: Session;
  meta: string;
  active: boolean;
  rowState: () => Accessor<SwitcherRowState>;
  timeLabel: string;
  onSelect: () => void;
  testID?: string;
}) {
  const rowState = props.rowState();
  return () => {
    const { session, active } = props;
    const state = rowState();
    const isStreaming = state.turnActivity !== null;
    const showUnreadDot = !isStreaming && state.unread && (!active || state.markedUnread);
    const showActivityDuration = (isStreaming || showUnreadDot) && state.hasActivityDuration;
    return (
      <View
        testID={props.testID}
        role="button"
        focusable
        accessibilityLabel={session.title?.trim() || t("sessions.sidebar.session.untitled")}
        onPress={props.onSelect}
        class={cx(
          "w-full flex-row items-center gap-3 rounded-xl px-2.5 py-2 active:bg-interactive-active focus-visible:ring-2 focus-visible:ring-ring transition-colors",
          active && "bg-interactive-selection text-interactive-selection-foreground",
        )}
      >
        <View class="min-w-0 flex-1 flex-col">
          <Text
            testID={props.testID ? `${props.testID}-title` : undefined}
            class={cx("truncate whitespace-nowrap text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", !active && "text-foreground")}
          >
            {session.title?.trim() || t("sessions.sidebar.session.untitled")}
          </Text>
          {props.meta ? (
            <Text testID={props.testID ? `${props.testID}-meta` : undefined} class="truncate whitespace-nowrap text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              {props.meta}
            </Text>
          ) : null}
        </View>
        {isStreaming || showUnreadDot ? <SessionActivityIndicator state={state.turnActivity ?? "unread"} /> : null}
        {showActivityDuration ? (
          <SessionActivityDuration sessionId={session.id} running={isStreaming} className="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" />
        ) : props.timeLabel ? (
          <Text testID={props.testID ? `${props.testID}-time` : undefined} class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] tabular-nums text-muted-foreground">
            {props.timeLabel}
          </Text>
        ) : null}
      </View>
    );
  };
}

export function MobileSessionSwitcher(props: MobileSessionSwitcherProps) {
  const shouldRender = signal(props.open);
  const exiting = signal(false);
  const currentSessionId = () => useSessionUIStore((state) => state.currentSessionId);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  effect(() => {
    if (props.open) {
      props.onShown?.();
      shouldRender.set(true);
      exiting.set(false);
      return;
    }
    if (!shouldRender()) return;
    exiting.set(true);
    const timer = setTimeout(() => {
      shouldRender.set(false);
      exiting.set(false);
    }, EXIT_MS);
    return () => clearTimeout(timer);
  });

  const insets = safeAreaInsets();
  const anchor = signal<{ origin: Point; size: Size } | null>(null);
  effect(() => {
    windowSize();
    const ref = props.open ? props.anchorRef?.() : null;
    if (!ref) return;
    let active = true;
    void ref.measure().then((measured) => {
      if (active && measured) anchor.set({ origin: measured.pagePosition, size: measured.bounds.size });
    });
    return () => { active = false; };
  });
  const frameLeft = () => insets().left;
  const frameWidth = () => Math.max(0, windowSize().width - insets().left - insets().right);
  const top = () => insets().top + HEADER_HEIGHT + PANEL_GAP;
  const anchorLeft = () => {
    if (props.anchorLeft !== undefined) return props.anchorLeft;
    const box = anchor();
    if (!box) return null;
    return Math.min(Math.max(box.origin.x - frameLeft(), POPOVER_EDGE), Math.max(POPOVER_EDGE, frameWidth() - TABLET_POPOVER_WIDTH - POPOVER_EDGE));
  };
  const pressedAnchor = (point: Point) => {
    const box = anchor();
    return Boolean(box && point.x >= box.origin.x && point.x <= box.origin.x + box.size.width
      && point.y >= box.origin.y && point.y <= box.origin.y + box.size.height);
  };

  const select = (item: SwitcherItem) => {
    const session = item.node.session;
    if (item.projectId) useProjectsStore.getState().setActiveProjectIdOnly(item.projectId);
    void useSessionUIStore.getState().setCurrentSession(session.id, resolveGlobalSessionDirectory(session));
    props.onClose();
  };

  return () => {
    if (!shouldRender()) return null;
    const left = anchorLeft();
    const isPopover = props.isTabletLayout === true && left !== null;
    const items = props.items ?? [];
    const current = currentSessionId();
    return (
      <Overlay
        testID={props.testID}
        class="absolute"
        style={{
          top: top(),
          left: frameLeft() + (isPopover ? left ?? POPOVER_EDGE : PHONE_INSET),
          width: isPopover ? Math.min(TABLET_POPOVER_WIDTH, frameWidth() - 2 * POPOVER_EDGE) : Math.max(0, frameWidth() - 2 * PHONE_INSET),
        }}
        onCancel={props.open ? () => props.onClose() : undefined}
        onPressOutside={props.open ? ({ pagePosition }) => { if (!pressedAnchor(pagePosition)) props.onClose(); } : undefined}
      >
        <View
          testID={id("panel")}
          role="dialog"
          accessibilityLabel={t("sessions.switcher.openAria")}
          class={cx(
            "flex-col overflow-hidden rounded-[20px] border border-edge bg-surface-elevated p-2 shadow-[0_4px_12px_rgb(0_0_0_/_0.08)] transition duration-[170ms]",
            exiting() ? "pointer-events-none -translate-y-1.5 scale-[0.985] opacity-0 duration-[140ms]" : "pointer-events-auto",
          )}
          style={{ maxHeight: Math.max(0, Math.min(windowSize().height * 0.72, windowSize().height - top() - 16)) }}
        >
          <OverlayScroll fitContent class="min-h-0 shrink" scrollClass="w-full" contentClass="flex-col gap-0.5">
            {items.length === 0 ? (
              <Text testID={id("empty")} class="px-3 py-6 text-center text-[13.5px] leading-[20px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
                {t("sessions.switcher.empty")}
              </Text>
            ) : (
              items.map((item, index) => {
                const session = item.node.session;
                const meta = [item.secondaryMeta?.projectLabel, item.secondaryMeta?.branchLabel].filter(Boolean).join(" · ");
                const active = session.id === current;
                return (
                  <SwitcherRow
                    testID={id(`row-${index}`)}
                    session={session}
                    meta={meta}
                    active={active}
                    rowState={() => props.useRowState
                      ? props.useRowState(session.id, () => session.id === currentSessionId())
                      : () => props.rowState?.(session.id, active) ?? IDLE_ROW}
                    timeLabel={props.timeLabel?.(session) ?? ""}
                    onSelect={() => select(item)}
                  />
                );
              })
            )}
          </OverlayScroll>
        </View>
      </Overlay>
    );
  };
}
