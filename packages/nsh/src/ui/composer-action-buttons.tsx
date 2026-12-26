import { cleanup, computed, effect, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import type { FollowUpBehavior } from "@/stores/messageQueueStore";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { StopIcon } from "./stop-icon";
import { TooltipContent } from "./tooltip";

export type ComposerActionButtonsProps = {
  isMobile: boolean;
  footerIconButtonClass: string;
  sendIconSizeClass: string;
  stopIconSizeClass: string;
  canSend: boolean;
  canAbort: boolean;
  canQueueFollowUp: boolean;
  hasContent: boolean;
  currentSessionId: string | null;
  newSessionDraftOpen: boolean;
  onPrimaryAction: () => void;
  onAbort: () => void;
  sendLabel?: string;
  escapeStops?: boolean;
  offline?: boolean;
  isVSCode?: boolean;
  followUpBehavior?: FollowUpBehavior;
  abortShortcut?: string;
  openTooltip?: "send" | "stop";
  testID?: string;
};

const REASON_CLASS = "shrink text-[12.5px] leading-[18px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const IDLE_DISC = "bg-oc-action-disc-idle text-muted-foreground";
const READY_DISC = "bg-surface-foreground dark:bg-surface-elevated-foreground text-oc-composer-background group-hover:bg-oc-action-disc-hover dark:group-hover:bg-oc-action-disc-hover";

type ActionProps = {
  class: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
  children: JSX.Element;
  hint?: JSX.Element;
  hintOpen?: boolean;
  wrapHint?: boolean;
  touch?: boolean;
  testID?: string;
};

function Action(props: ActionProps) {
  const open = signal<boolean | undefined>(undefined);
  const shown = signal(false);
  let longPressed = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(closeTimer));

  const hint = () => props.hint === undefined ? undefined : (
    <TooltipContent
      testID={props.testID && `${props.testID}-tooltip`}
      side="top"
      sideOffset={8}
      open={props.hintOpen ?? open()}
      onOpenChange={shown.set}
    >
      {props.hint}
    </TooltipContent>
  );
  const dismiss = () => {
    open.set(false);
    shown.set(false);
  };
  const reset = () => open.set(undefined);
  effect(() => {
    if (props.hintOpen === undefined && (open() ?? shown())) {
      return keymap.bind("escape", dismiss, { when: "always" });
    }
  });
  const button = () => (
    <View
      testID={props.testID}
      class={cx("group flex-row shrink-0 items-center justify-center", props.class)}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      tooltip={props.wrapHint ? undefined : hint()}
      onFocus={() => {
        if (props.hint !== undefined && inputModality() === "keyboard") open.set(true);
      }}
      onBlur={reset}
      onMouseLeave={() => {
        if (open() === false) reset();
      }}
      delayLongPress={props.touch && props.hint !== undefined ? 600 : undefined}
      onLongPress={props.touch && props.hint !== undefined ? () => {
        clearTimeout(closeTimer);
        longPressed = true;
        open.set(true);
      } : undefined}
      onPressDown={() => {
        longPressed = false;
        clearTimeout(closeTimer);
      }}
      onPressUp={() => {
        if (longPressed) {
          closeTimer = setTimeout(() => {
            longPressed = false;
            reset();
          }, 1600);
        }
      }}
      onPress={(event) => {
        if (longPressed && event.clickCount !== 0) return;
        if (open() || shown()) dismiss();
        props.onPress();
      }}
    >
      {props.children}
    </View>
  );

  return () => props.wrapHint ? <View tooltip={hint()}>{button()}</View> : button();
}

export function ComposerActionButtons(props: ComposerActionButtonsProps) {
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const actionSlot = () => cx(
    props.footerIconButtonClass,
    !props.isMobile && !props.isVSCode && "h-7 w-7",
    props.isMobile && "justify-end",
  );
  const disc = () => cx("shrink-0 items-center justify-center rounded-full", props.isMobile ? "size-7" : "size-full");
  const stopText = () => t(props.offline ? "connection.unavailable.reconnectToStop" : "chat.chatInput.actions.stopGeneratingAria");
  const abortShortcut = () => props.escapeStops ? props.abortShortcut ?? "Esc Esc" : undefined;
  const stopIcon = () => <StopIcon testID={id("stop-icon")} class={cx(props.stopIconSizeClass, "text-status-error")} />;
  const touch = () => props.isMobile || platform.idiom === "phone" || platform.idiom === "pad";
  const queuesFollowUp = () => (props.followUpBehavior ?? "queue") === "queue";
  const sendEnabled = () => !props.offline && (props.canAbort
    ? Boolean(props.currentSessionId)
    : props.canSend && Boolean(props.currentSessionId || props.newSessionDraftOpen));
  const sendText = () => {
    if (props.offline) return t("connection.unavailable.reconnectToSend");
    if (props.canAbort && queuesFollowUp()) return t("chat.chatInput.actions.queueMessageAria");
    if (!props.canAbort && props.sendLabel !== undefined) return props.sendLabel;
    return t("chat.chatInput.actions.sendMessageAria");
  };
  const sendHint = () => props.canAbort && abortShortcut() ? (
    <View class="flex-row items-center gap-1.5">
      <Text>{sendText()}</Text>
      <Text accessibilityElementsHidden class="text-muted-foreground">{"·"}</Text>
      <TooltipLabelWithShortcut label={t("chat.chatInput.actions.stopGeneratingAria")} shortcut={abortShortcut()} />
    </View>
  ) : <Text>{sendText()}</Text>;

  const onlyStops = computed(() => props.canAbort && !props.hasContent);
  return () => onlyStops() ? (
    <>
      {props.offline ? <Text testID={id("reason")} class={REASON_CLASS}>{stopText()}</Text> : null}
      <Action
        testID={id("stop")}
        class={actionSlot()}
        label={stopText()}
        disabled={Boolean(props.offline)}
        onPress={props.onAbort}
        hint={abortShortcut()
          ? <TooltipLabelWithShortcut label={stopText()} shortcut={abortShortcut()} />
          : <Text>{stopText()}</Text>}
        hintOpen={props.openTooltip === "stop" ? true : undefined}
        touch={touch()}
      >
        <View testID={id("stop-disc")} class={cx(disc(), IDLE_DISC)} accessibilityElementsHidden>
          {stopIcon()}
        </View>
      </Action>
    </>
  ) : (
    <>
      {props.offline ? <Text testID={id("reason")} class={REASON_CLASS}>{sendText()}</Text> : null}
      {props.canAbort && !props.escapeStops ? (
        <Action
          testID={id("stop")}
          class={props.footerIconButtonClass}
          label={stopText()}
          disabled={Boolean(props.offline)}
          onPress={props.onAbort}
          hint={<Text>{stopText()}</Text>}
          hintOpen={props.openTooltip === "stop" ? true : undefined}
          touch={touch()}
        >
          {stopIcon()}
        </Action>
      ) : null}
      <Action
        testID={id("send")}
        class={actionSlot()}
        label={sendText()}
        disabled={!sendEnabled()}
        onPress={props.onPrimaryAction}
        hint={props.isMobile ? undefined : sendHint()}
        wrapHint={!props.isMobile}
        hintOpen={props.openTooltip === "send" ? true : undefined}
        touch={touch()}
      >
        <View testID={id("send-disc")} class={cx(disc(), sendEnabled() ? READY_DISC : IDLE_DISC)} accessibilityElementsHidden>
          <Icon
            testID={id(!props.offline && props.canQueueFollowUp && queuesFollowUp() ? "time" : "arrow-up")}
            name={!props.offline && props.canQueueFollowUp && queuesFollowUp() ? "time" : "arrow-up"}
            class={props.sendIconSizeClass}
          />
        </View>
      </Action>
    </>
  );
}
