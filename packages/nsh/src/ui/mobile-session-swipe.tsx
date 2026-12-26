import { Clipboard, cleanup, computed, createAnimatedValue, effect, signal, untracked, View } from "nsh";
import type { GestureResponderEvent, JSX, StyleProp, ViewStyle } from "nsh";

import { direction, t } from "../lib/i18n";
import type { LayoutDirection } from "../lib/i18n";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { plainToast as toast } from "./toast";

export const ROW_ACTION_SLOT_WIDTH = 48;
export const ROW_ACTIONS_WIDTH = 4 * ROW_ACTION_SLOT_WIDTH;

const ROW_SWIPE_SNAP_MS = 180;
const SWIPE_THRESHOLD = 8;
const CONTENT_CLASS = "relative flex w-full flex-row items-center bg-background";
const ACTION_CLASS = `flex-1 items-center justify-center transition-colors ${FOCUS_FILL}`;
const NEUTRAL_ACTION = "text-muted-foreground active:text-foreground transition-colors";

export type MobileSwipeActionsRowProps = {
  actionsWidth: number;
  actions: JSX.Element;
  revealed: boolean;
  onRevealedChange: (revealed: boolean) => void;
  dataActiveSession?: boolean;
  sessionId?: string;
  contentClassName?: string;
  contentStyle?: StyleProp<ViewStyle>;
  sessionActivity?: "busy" | "waiting" | "failed" | "idle";
  children: JSX.Element;
  direction?: LayoutDirection;
  testID?: string;
};

export function MobileSwipeActionsRow(props: MobileSwipeActionsRowProps) {
  const layoutDirection = () => props.direction ?? direction();
  const sign = () => layoutDirection() === "rtl" ? -1 : 1;
  const restingOffset = computed(() => props.revealed ? props.actionsWidth * sign() : 0);
  const left = signal(restingOffset());
  const translation = createAnimatedValue(0);
  const actionsShown = signal(left() !== 0);
  const actionsBuilt = signal(untracked(actionsShown));
  effect(() => { if (actionsShown() || props.revealed) actionsBuilt.set(true); });
  let offset = left();
  let snapVersion = 0;
  let snapping = false;
  let start: { x: number; y: number; identifier: number } | undefined;
  let dragging = false;

  const settle = (next: number) => {
    snapping = false;
    left.set(next);
    translation.set(0);
    actionsShown.set(next !== 0);
  };

  const move = (next: number, animate: boolean) => {
    if (animate && snapping && next === offset) return;
    const previous = offset;
    const version = ++snapVersion;
    offset = next;
    snapping = animate && next !== previous;
    if (snapping) {
      actionsShown.set(true);
      void translation.timing(next - left(), { duration: ROW_SWIPE_SNAP_MS, easing: "easeOut" }).then(({ finished }) => {
        if (finished && version === snapVersion) settle(next);
      });
    } else if (animate) {
      settle(next);
    } else {
      translation.set(next - left());
      actionsShown.set(next !== 0);
    }
  };

  effect(() => {
    const next = restingOffset();
    untracked(() => move(next, true));
  });
  cleanup(() => {
    snapVersion += 1;
    if (snapping) void translation.stop();
  });

  const trackStart = (event: GestureResponderEvent) => {
    if (event.pointerType !== "touch" || event.touches.length !== 1) return;
    const finger = event.touches[0];
    start = { x: finger.pageX, y: finger.pageY, identifier: finger.identifier };
  };

  const canSwipe = (event: GestureResponderEvent) => {
    if (!start || event.touches.length !== 1 || props.actionsWidth <= 0) return false;
    const x = Math.abs(event.pageX - start.x);
    return x >= SWIPE_THRESHOLD && x > Math.abs(event.pageY - start.y);
  };

  const followFinger = (event: GestureResponderEvent) => {
    if (!start || event.identifier !== start.identifier) return;
    const delta = (event.pageX - start.x) * sign();
    const base = props.revealed ? props.actionsWidth : 0;
    move(Math.max(0, Math.min(props.actionsWidth, base + delta)) * sign(), false);
  };

  const endSwipe = () => {
    start = undefined;
    if (!dragging) return;
    dragging = false;
    const reveal = offset * sign() > props.actionsWidth / 2;
    move(reveal ? props.actionsWidth * sign() : 0, true);
    if (reveal !== props.revealed) props.onRevealedChange(reveal);
  };

  return (
    <View
      testID={props.testID}
      nativeID={props.sessionId}
      class="relative overflow-hidden rounded-lg"
      style={{ direction: layoutDirection() }}
      onTouchStart={trackStart}
      onTouchEnd={endSwipe}
      onTouchCancel={endSwipe}
      onMoveShouldSetResponder={canSwipe}
      onResponderGrant={() => {
        dragging = true;
        return true;
      }}
      onResponderMove={followFinger}
      onResponderRelease={endSwipe}
      onResponderTerminate={endSwipe}
    >
      <View
        class="absolute inset-y-0 start-0 flex-row items-stretch"
        style={{ width: props.actionsWidth, visibility: actionsShown() ? "visible" : "hidden", pointerEvents: props.revealed ? "auto" : "none" }}
        accessibilityElementsHidden={!props.revealed}
      >
        {actionsBuilt() ? props.actions : null}
      </View>
      <View
        class={`${props.contentClassName ?? CONTENT_CLASS} rounded-lg`}
        style={[props.contentStyle, { left: left(), translate: [translation, 0] }]}
        accessibilityState={{ current: props.sessionActivity && props.dataActiveSession ? "page" : undefined }}
      >
        {props.children}
      </View>
    </View>
  );
}

type MobileSessionWorkAction = { inWork: boolean; onToggle: () => void };
type MobileSessionPinAction = { pinned: boolean; onToggle: () => void };

export type MobileSessionRowActionsProps = {
  sessionId: string;
  title: string;
  revealed: boolean;
  confirmingDelete: boolean;
  onArchive?: () => void;
  onRequestDelete?: () => void;
  onConfirmDelete?: () => void;
  onRequestRename?: () => void;
  onRevealedChange?: (revealed: boolean) => void;
  work?: MobileSessionWorkAction;
  pin?: MobileSessionPinAction;
  copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>;
  testID?: string;
};

async function copyToClipboard(text: string) {
  return { ok: (await Clipboard.writeText(text)) !== "failed" };
}

type RowActionProps = {
  id?: string;
  revealed: boolean;
  label: string;
  icon: IconName;
  class: string;
  large?: boolean;
  onPress?: () => void;
};

function RowAction(props: RowActionProps) {
  return (
    <View
      testID={props.revealed ? props.id : undefined}
      accessible
      role="button"
      accessibilityLabel={props.label}
      accessibilityElementsHidden={!props.revealed}
      disabled={!props.revealed}
      focusable={props.revealed}
      onPress={() => props.onPress?.()}
      class={`${ACTION_CLASS} ${props.class}`}
    >
      <Icon name={props.icon} class={props.large ? "size-5" : "size-[18px]"} />
    </View>
  );
}

export function MobileSessionRowActions(props: MobileSessionRowActionsProps) {
  const id = (action: string) => props.testID ? `${props.testID}-${action}` : undefined;
  const handleCopySessionId = async () => {
    const { sessionId, onRevealedChange, copyTextToClipboard = copyToClipboard } = props;
    const successMessage = t("sessions.sidebar.session.copyId.success");
    const errorMessage = t("sessions.sidebar.session.copyId.error");
    const result = await Promise.resolve().then(() => copyTextToClipboard(sessionId)).catch(() => null);
    if (!result?.ok) {
      toast.error(errorMessage);
      return;
    }
    onRevealedChange?.(false);
    toast.success(successMessage);
  };

  return (
    <>
      <RowAction
        id={id("archive")}
        revealed={props.revealed}
        label={t("mobile.sessions.archiveSessionAria", { title: props.title })}
        icon="archive"
        class={NEUTRAL_ACTION}
        onPress={props.onArchive}
      />
      <If when={props.pin}>{(pin) => (
        <RowAction
          id={id("pin")}
          revealed={props.revealed}
          label={pin().pinned ? t("sessions.sidebar.session.menu.unpin") : t("sessions.sidebar.session.menu.pin")}
          icon={pin().pinned ? "unpin" : "pushpin"}
          class={NEUTRAL_ACTION}
          onPress={() => { pin().onToggle(); props.onRevealedChange?.(false); }}
        />
      )}</If>
      <If when={props.work}>{(work) => (
        <RowAction
          id={id("work")}
          revealed={props.revealed}
          label={work().inWork ? t("sessions.sidebar.session.work.markDone") : t("sessions.sidebar.session.work.track")}
          icon={work().inWork ? "check" : "eye"}
          large={work().inWork}
          class={`active:opacity-80 ${work().inWork ? "text-status-success" : NEUTRAL_ACTION}`}
          onPress={() => { work().onToggle(); props.onRevealedChange?.(false); }}
        />
      )}</If>
      <RowAction
        id={id(props.confirmingDelete ? "confirm-delete" : "delete")}
        revealed={props.revealed}
        label={props.confirmingDelete
          ? t("mobile.sessions.confirmDeleteSessionAria", { title: props.title })
          : t("mobile.sessions.deleteSessionAria", { title: props.title })}
        icon="delete-bin"
        class={props.confirmingDelete ? "rounded-lg bg-destructive text-destructive-foreground" : "text-status-error active:opacity-80 transition-colors"}
        onPress={props.confirmingDelete ? props.onConfirmDelete : props.onRequestDelete}
      />
      <RowAction
        id={id("rename")}
        revealed={props.revealed}
        label={t("mobile.sessions.renameSessionAria", { title: props.title })}
        icon="edit-2"
        class={NEUTRAL_ACTION}
        onPress={props.onRequestRename}
      />
      <RowAction
        id={id("copy")}
        revealed={props.revealed}
        label={t("sessions.sidebar.session.menu.copyId")}
        icon="file-copy"
        class={NEUTRAL_ACTION}
        onPress={() => { void handleCopySessionId(); }}
      />
    </>
  );
}
