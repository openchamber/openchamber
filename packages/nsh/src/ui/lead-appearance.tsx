import { computed, inputModality, signal, Text, untracked, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";
import { Popover } from "nsh/base";
import type { OpenChangeReason } from "nsh/base";

import {
  LEAD_BOT_ICONS,
  LEAD_BOT_KEYS,
  LEAD_COLOR_KEYS,
  leadColorValue,
  shuffledLeadAvatar,
} from "@/lib/leadAvatar";
import type { LeadAvatar, LeadBotKey, LeadColorKey } from "@/lib/leadAvatar";
import type { Session } from "@/lib/opencode/model";
import { getLeadAvatar, getLeadMarkAt } from "@/lib/sessionLead";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { direction, t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { DROPDOWN_MENU_ORIGIN, DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS } from "./dropdown-menu/dropdown-menu";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { SettingsColorField } from "./settings-color-field";
import { SETTINGS_FIELD_LABEL_CLASS } from "./settings-section";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type LeadAppearanceAnchor = { at: ViewRef; side: "inline-end" | "bottom" };

export type LeadAppearanceRequest = {
  session: Session;
  markAt: number | null;
  anchor: LeadAppearanceAnchor | null;
  isCurrent: () => boolean;
  returnFocus?: ViewRef;
};

type FocusHandoff = { request: LeadAppearanceRequest | null; interacted: boolean; handedOff: boolean };

export type LeadAvatarPick = { at: number; avatar: LeadAvatar; directory: string };

export type LeadAppearanceHostProps = {
  request?: LeadAppearanceRequest | null;
  onClose?: () => void;
  shownAvatar?: LeadAvatar;
  pickAvatar?: (sessionId: string, pick: LeadAvatarPick, onFailure: () => void) => void;
  isMobile?: boolean;
  testID?: string;
};

const botLabel = (key: LeadBotKey) => t(`sessions.leadAppearance.bot.${key}`);
const colorLabel = (key: LeadColorKey) => t(`sessions.leadAppearance.colorToken.${key}`);

const BOT_CELL_CLASS =
  "size-8 items-center justify-center rounded-md transition-colors";
const FOCUS_FILL = { backgroundImage: "linear-gradient(var(--interactive-hover), var(--interactive-hover))" };
const POPUP_CLASS = `rounded-xl bg-dropdown-popup-bg p-3 text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`;

const COLUMNS = 8;
const BOT_ROWS = Array.from({ length: LEAD_BOT_KEYS.length / COLUMNS }, (_, row) =>
  LEAD_BOT_KEYS.slice(row * COLUMNS, (row + 1) * COLUMNS));

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function SymbolButton(props: { symbol: LeadBotKey; selected: boolean; onPress: () => void; testID?: string }) {
  const keyboardHint = signal(false);
  const label = () => botLabel(props.symbol);
  return (
    <View class="min-w-0 flex-1 basis-0 items-start">
      <Tooltip testID={part(props.testID, `tooltip-${props.symbol}`)} side="top" sideOffset={6} delay={0} open={keyboardHint() || undefined} content={<Text>{label()}</Text>}>
        <TooltipPressable
          testID={part(props.testID, `symbol-${props.symbol}`)}
          role="button"
          accessibilityLabel={label()}
          accessibilityState={{ pressed: props.selected }}
          focusVisibleStyle={FOCUS_FILL}
          onFocus={() => { if (inputModality() === "keyboard") keyboardHint.set(true); }}
          onBlur={() => keyboardHint.set(false)}
          onPress={() => {
            keyboardHint.set(false);
            props.onPress();
          }}
          class={cx(
            BOT_CELL_CLASS,
            props.selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground hover:bg-interactive-hover",
          )}
        >
          <Icon name={LEAD_BOT_ICONS[props.symbol]} class="size-4" />
        </TooltipPressable>
      </Tooltip>
    </View>
  );
}

function LeadAppearancePicker(props: {
  sessionId: string;
  directory: string;
  at: number;
  avatar: LeadAvatar;
  autoFocus?: boolean;
  pickAvatar?: (sessionId: string, pick: LeadAvatarPick, onFailure: () => void) => void;
  testID?: string;
}) {
  const avatar = () => props.avatar;
  const save = (next: LeadAvatar) => {
    const current = avatar();
    if (next.icon === current.icon && next.color === current.color) return;
    props.pickAvatar?.(props.sessionId, { at: props.at, avatar: next, directory: props.directory }, () => toast.error(t("sessions.leadAppearance.failed")));
  };
  const presets = () => LEAD_COLOR_KEYS.map((key) => ({
    id: key,
    value: key,
    paint: leadColorValue(key),
    title: colorLabel(key),
    label: colorLabel(key),
  }));

  return (
    <View testID={props.testID} class="gap-4">
      <View class="gap-2">
        <Text testID={part(props.testID, "color-label")} class={SETTINGS_FIELD_LABEL_CLASS}>{t("sessions.leadAppearance.color")}</Text>
        <SettingsColorField
          testID={part(props.testID, "color")}
          value={avatar().color ?? ""}
          onChange={(color: string) => save({ icon: avatar().icon, color: color || null })}
          presets={presets()}
          autoFocus={props.autoFocus}
          hexAlways
          labels={{
            empty: t("sessions.leadAppearance.colorNone"),
            swatch: (color: string) => color,
            custom: t("sessions.leadAppearance.colorCustomAria"),
            hex: t("sessions.leadAppearance.colorHexAria"),
          }}
        />
      </View>
      <View class="gap-2">
        <View class="flex-row items-center justify-between gap-2">
          <Text testID={part(props.testID, "symbol-label")} class={SETTINGS_FIELD_LABEL_CLASS}>{t("sessions.leadAppearance.symbol")}</Text>
          <Button testID={part(props.testID, "shuffle")} size="xs" variant="ghost" class="focus-visible:bg-interactive-hover" accessibilityLabel={t("sessions.leadAppearance.shuffle")} onPress={() => save(shuffledLeadAvatar(avatar(), Math.random))}>
            <Icon name="shuffle" class="size-3.5" />
            <Text>{t("sessions.leadAppearance.shuffle")}</Text>
          </Button>
        </View>
        <View testID={part(props.testID, "symbols")} class="gap-1">
          {BOT_ROWS.map((row) => (
            <View class="flex-row gap-1">
              {row.map((key) => <SymbolButton testID={props.testID} symbol={key} selected={key === avatar().icon} onPress={() => save({ icon: key, color: avatar().color })} />)}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export function LeadAppearanceHost(props: LeadAppearanceHostProps) {
  const request = () => props.request ?? null;
  const held = select(useGlobalSessionsStore, (state) => {
    const pending = request();
    return pending ? state.entityById.get(pending.session.id) : undefined;
  });
  const close = () => props.onClose?.();

  let handoff: FocusHandoff = { request: null, interacted: false, handedOff: false };
  const handoffFor = () => {
    if (handoff.request !== request()) handoff = { request: request(), interacted: false, handedOff: false };
    return handoff;
  };

  const lead = computed(() => {
    const pending = request();
    if (!pending?.isCurrent()) return null;
    const session = held() ?? pending.session;
    const avatar = getLeadAvatar(session);
    const at = getLeadMarkAt(session);
    return avatar && at !== null && at === pending.markAt ? { sessionId: session.id, directory: session.directory, avatar, at } : null;
  });
  const open = computed(() => lead() !== null);
  const picker = (autoFocus: boolean) => {
    const current = untracked(lead);
    return current ? <LeadAppearancePicker
      testID={part(props.testID, "picker")}
      sessionId={lead()?.sessionId ?? current.sessionId}
      directory={current.directory}
      at={lead()?.at ?? current.at}
      avatar={props.shownAvatar ?? lead()?.avatar ?? current.avatar}
      pickAvatar={props.pickAvatar}
      autoFocus={autoFocus}
    /> : null;
  };

  const onOpenChange = ({ open: nextOpen, reason }: { open: boolean; reason: OpenChangeReason }) => {
    if (nextOpen || !open()) return;
    const state = handoffFor();
    if (reason === "focus" && !state.interacted && !state.handedOff) {
      state.handedOff = true;
      return;
    }
    const returnFocus = reason === "cancel" ? state.request?.returnFocus : undefined;
    close();
    returnFocus?.focus();
  };
  const interact = () => { handoffFor().interacted = true; };
  let pressedInside = false;
  const pressInside = () => { interact(); pressedInside = true; };
  const typeInside = () => { interact(); pressedInside = false; };

  return () => {
    const anchor = request()?.anchor ?? null;
    if (props.isMobile || !anchor) {
      return (
        <MobileOverlayPanel testID={part(props.testID, "sheet")} open={open()} title={t("sessions.leadAppearance.title")} closeLabel={t("dialog.common.actions.close")} onClose={close}>
          <View class="p-4">{open() ? picker(false) : null}</View>
        </MobileOverlayPanel>
      );
    }
    return (
      <Popover
        open={open()}
        onOpenChange={onOpenChange}
        anchor={anchor.at}
        placement={anchor.side === "bottom" ? "bottom" : direction() === "rtl" ? "left" : "right"}
        align="start"
        offset={6}
        margin={8}
        popupClass={`transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${DROPDOWN_MENU_ORIGIN[anchor.side === "bottom" ? "bottom" : direction() === "rtl" ? "left" : "right"].start}`}
        popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
        popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      >
        <View
          testID={part(props.testID, "popover")}
          role="dialog"
          accessibilityLabel={t("sessions.leadAppearance.title")}
          class={POPUP_CLASS}
          style={{ width: Math.min(360, windowSize().width - 32), direction: direction() }}
          onPressDown={pressInside}
          onTouchStartCapture={pressInside}
          onKeyDown={typeInside}
          onFocusOut={() => { if (!pressedInside) onOpenChange({ open: false, reason: "focus" }); }}
        >
          {open() ? picker(true) : null}
        </View>
      </Popover>
    );
  };
}
