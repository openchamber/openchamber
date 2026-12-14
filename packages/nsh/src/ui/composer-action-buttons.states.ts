import type { ComposerActionButtonsProps } from "./composer-action-buttons";

type Props = Omit<ComposerActionButtonsProps, "onPrimaryAction" | "onAbort" | "testID">;
type Mode = "online" | "offline" | "steer" | "vscode";

export type ComposerActionButtonsState = {
  id: string;
  mode: Mode;
  width: number;
  direction: "ltr" | "rtl";
  props: Props;
};

const FOOTER_BUTTON = "flex cursor-pointer items-center justify-center text-foreground transition-none outline-none focus:outline-none flex-shrink-0 disabled:cursor-not-allowed";
const DESKTOP = `${FOOTER_BUTTON} h-6 w-6`;
const RUNNING = { canAbort: true, canSend: false, canQueueFollowUp: true };
const MOBILE = { isMobile: true, footerIconButtonClass: `${FOOTER_BUTTON} h-8 w-8` };
const OFFLINE = { offline: true };

export const LONG_SEND_LABEL = "Send the message and all attached files to the current session";

function state(
  name: string,
  props: Partial<Props> = {},
  mode: Mode = "online",
  width = 320,
  direction: "ltr" | "rtl" = "ltr",
): ComposerActionButtonsState {
  return {
    id: `composer-action-buttons-${name}`,
    mode,
    width,
    direction,
    props: {
      isMobile: false,
      footerIconButtonClass: DESKTOP,
      sendIconSizeClass: "h-4 w-4",
      stopIconSizeClass: "h-4 w-4",
      canSend: true,
      canAbort: false,
      canQueueFollowUp: false,
      hasContent: true,
      currentSessionId: "session-1",
      newSessionDraftOpen: false,
      ...props,
    },
  };
}

export const composerActionButtonsStates = [
  state("send"),
  state("empty", { canSend: false, hasContent: false }),
  state("no-session", { currentSessionId: null }),
  state("draft", { currentSessionId: null, newSessionDraftOpen: true }),
  state("queue", { ...RUNNING, escapeStops: true }),
  state("arrow-follow-up", { ...RUNNING, canQueueFollowUp: false, escapeStops: true }),
  state("stop", { ...RUNNING, hasContent: false, escapeStops: true }),
  state("paired", RUNNING),
  state("queue-no-session", { ...RUNNING, currentSessionId: null, newSessionDraftOpen: true, escapeStops: true }),
  state("small-send", { footerIconButtonClass: `${FOOTER_BUTTON} h-5 w-5` }),
  state("small-queue", { ...RUNNING, footerIconButtonClass: `${FOOTER_BUTTON} h-5 w-5`, escapeStops: true }),
  state("small-stop", { ...RUNNING, hasContent: false, footerIconButtonClass: `${FOOTER_BUTTON} h-5 w-5` }),
  state("phone-send", MOBILE),
  state("phone-empty", { ...MOBILE, canSend: false, hasContent: false }),
  state("phone-stop", { ...RUNNING, ...MOBILE, hasContent: false }),
  state("phone-queue", { ...RUNNING, ...MOBILE }, "online", 124),
  state("rtl", RUNNING, "online", 320, "rtl"),
  state("long", { sendLabel: LONG_SEND_LABEL }, "online", 124),
  state("steer", { ...RUNNING, escapeStops: true, followUpBehavior: "steer" }, "steer"),
  state("steer-open", { ...RUNNING, followUpBehavior: "steer", openTooltip: "send" }, "steer"),
  state("offline-send", OFFLINE, "offline", 320, "rtl"),
  state("offline-stop", { ...OFFLINE, ...RUNNING, hasContent: false }, "offline", 320, "rtl"),
  state("offline-pair", { ...OFFLINE, ...RUNNING }, "offline", 320, "rtl"),
  state("offline-phone-pair", { ...OFFLINE, ...RUNNING, ...MOBILE }, "offline", 224, "rtl"),
  state("vscode", {
    ...RUNNING,
    isVSCode: true,
    footerIconButtonClass: `${FOOTER_BUTTON} h-5 w-5`,
    sendIconSizeClass: "h-3.5 w-3.5",
    stopIconSizeClass: "h-3.5 w-3.5",
  }, "vscode"),
];

export const composerActionButtonsInsets = { horizontal: 240, vertical: 56, gap: 8, actionGap: 6 };
