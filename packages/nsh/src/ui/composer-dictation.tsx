import { cleanup, computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { DictationWaveform } from "./dictation-waveform";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { ScrollableOverlay } from "./scrollable-overlay";
import { FOCUS_FILL } from "./focus";
import { KeepFieldFocus } from "./keep-field-focus";
import { Tooltip, TooltipContent, TooltipView, useKeyboardHint } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { t } from "../lib/i18n";

export type DictationStatus = "idle" | "recording" | "uploading" | "failed";

export type DictationLevelListener = (level: number) => void;

export type ComposerDictationEngine = {
  status: DictationStatus;
  partialTranscript: string;
  duration: number;
  error: string | null;
  errorReason: string | null;
  subscribeLevel: (listener: DictationLevelListener) => () => void;
  onTranscript?: (listener: (text: string) => void) => () => void;
  startDictation: () => void;
  confirmDictation: (action: "insert" | "send") => void;
  cancelDictation: () => void;
  retryFailedDictation: () => void;
  acceptPartialTranscript: () => void;
  discardFailedDictation: () => void;
};

export type FieldRecordingView = {
  status: DictationStatus;
  duration: number;
  error: string | null;
  errorReason: string | null;
  partialTranscript: string;
};

export type DictationStatusActions = {
  finish: () => void;
  cancel: () => void;
  retry: () => void;
  discard: () => void;
  acceptPartial: () => void;
  subscribeLevel: (listener: DictationLevelListener) => () => void;
};

export type DictationToggleRequest = {
  id: number;
  startOnly?: boolean;
};

export type ComposerDictationProps = {
  radius?: number | string;
  isMobile: boolean;
  footerIconButtonClass: string;
  footerPaddingClass: string;
  iconSizeClass: string;
  sendIconSizeClass: string;
  disabled?: boolean;
  onInsert: (text: string) => void;
  onInsertAndSend: (text: string) => void;
  onStart?: () => void;
  onSendStart?: () => void;
  onActiveChange?: (active: boolean) => void;
  onContentHeightChange?: (height: number | null) => void;
  renderTrigger?: boolean;
  topAccessory?: JSX.Element;
  dictation?: ComposerDictationEngine;
  supported?: boolean;
  dictationEnabled?: boolean;
  dictationAutoSend?: boolean;
  promptReadOnly?: boolean;
  selectingMessages?: boolean;
  dictationShortcut?: string;
  downloadPercent?: number | null;
  footerHeight?: number | null;
  toggleRequest?: DictationToggleRequest | null;
  onRecordingChange?: (view: FieldRecordingView | null, actions: DictationStatusActions) => void;
  testID?: string;
};

type Owner = { readonly composer: true };

let recordingOwner: Owner | null = null;

const BLINK_MS = 1000;
const FOLLOW_END_SLACK = 24;

const formatDuration = (seconds: number): string => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

const IDLE_VIEW: FieldRecordingView = { status: "idle", duration: 0, error: null, errorReason: null, partialTranscript: "" };

const noLevels = () => () => undefined;

export function ComposerDictation(props: ComposerDictationProps) {
  const owner: Owner = { composer: true };
  const ownsRecording = () => {
    recordingOwner ??= owner;
    return recordingOwner === owner;
  };
  let pendingAction: "insert" | "send" | null = null;

  const view = (): FieldRecordingView => props.dictation ?? IDLE_VIEW;
  const status = computed(() => view().status);
  const supported = () => props.supported ?? props.dictation !== undefined;
  const dictationEnabled = () => props.dictationEnabled ?? false;
  const keyConfirmAction = () => (props.dictationAutoSend && !props.promptReadOnly && !props.selectingMessages ? "send" : "insert");
  const shown = () => supported() && (dictationEnabled() || status() !== "idle");
  const isActive = () => status() !== "idle";
  const isModelDownloading = () => status() === "recording" && view().errorReason === "model_download_in_progress";
  const hasSalvageText = () => status() === "failed" && Boolean(view().partialTranscript.trim());
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  effect(() => {
    const engine = props.dictation;
    return engine?.onTranscript?.((text) => {
      const action = pendingAction;
      pendingAction = null;
      if (action === "send") props.onInsertAndSend(text);
      else props.onInsert(text);
    });
  });

  effect(() => {
    if (status() === "idle" && recordingOwner === owner) recordingOwner = null;
  });
  cleanup(() => {
    if (recordingOwner === owner) recordingOwner = null;
  });

  const startRecording = () => {
    if (!supported() || !dictationEnabled() || props.disabled || recordingOwner || untracked(status) !== "idle") return;
    if (!props.dictation) return;
    recordingOwner = owner;
    props.dictation.startDictation();
  };

  const confirmWith = (action: "insert" | "send") => {
    pendingAction = action;
    if (action === "send") props.onSendStart?.();
    props.dictation?.confirmDictation(action);
  };
  const cancel = () => props.dictation?.cancelDictation();
  const retry = () => {
    pendingAction = "insert";
    props.dictation?.retryFailedDictation();
  };
  const acceptPartial = () => {
    pendingAction = "insert";
    props.dictation?.acceptPartialTranscript();
  };
  const discard = () => props.dictation?.discardFailedDictation();

  let wasIdle = untracked(status) === "idle";
  effect(() => {
    const idle = status() === "idle";
    if (wasIdle && !idle) untracked(() => props.onStart?.());
    wasIdle = idle;
  });

  effect(() => {
    const active = status() !== "idle";
    untracked(() => props.onActiveChange?.(active));
  });

  let lastToggle = untracked(() => props.toggleRequest?.id);
  effect(() => {
    const request = props.toggleRequest;
    if (!request || request.id === lastToggle) return;
    lastToggle = request.id;
    untracked(() => {
      if (!shown()) return;
      if (recordingOwner && recordingOwner !== owner) return;
      if (status() === "idle") startRecording();
      else if (status() === "recording" && !request.startOnly) confirmWith(keyConfirmAction());
    });
  });

  effect(() => {
    if (status() !== "recording" || props.selectingMessages) return;
    const unbindEnter = keymap.bind(
      "enter",
      () => {
        if (ownsRecording()) confirmWith(untracked(keyConfirmAction));
      },
      { when: "always", forFocus: true, overFocused: true },
    );
    const unbindEscape = keymap.bind(
      "escape",
      () => {
        if (ownsRecording()) cancel();
      },
      { when: "always", overFocused: true },
    );
    return () => {
      unbindEnter();
      unbindEscape();
    };
  });

  const actions: DictationStatusActions = {
    finish: () => confirmWith("insert"),
    cancel,
    retry,
    discard,
    acceptPartial,
    subscribeLevel: (listener) => (props.dictation?.subscribeLevel ?? noLevels)(listener),
  };
  effect(() => {
    const current = view();
    const published = current.status === "idle" ? null : { ...current };
    untracked(() => props.onRecordingChange?.(published, actions));
  });

  const blinkDim = signal(false);
  effect(() => {
    if (status() !== "recording") {
      blinkDim.set(false);
      return;
    }
    const timer = setInterval(() => blinkDim.set(!untracked(blinkDim)), BLINK_MS);
    return () => clearInterval(timer);
  });

  let scroller: ScrollRef | undefined;
  let reported = false;
  let followEnd = true;
  const areaPadding = () => (props.isMobile ? 14 + 10 : 20 + 8);
  effect(() => {
    if (hasSalvageText()) return;
    followEnd = true;
    if (!reported) return;
    reported = false;
    untracked(() => props.onContentHeightChange?.(null));
  });
  cleanup(() => {
    if (reported) props.onContentHeightChange?.(null);
  });
  const reportContentHeight = (height: number) => {
    if (!untracked(hasSalvageText)) return;
    reported = true;
    props.onContentHeightChange?.(height + areaPadding());
    if (followEnd) scroller?.scrollToEnd({ animated: false });
  };

  const placeholderText = () => {
    if (status() === "failed") return "";
    if (status() === "uploading") return t("chat.dictation.processing");
    if (isModelDownloading()) {
      const percent = props.downloadPercent ?? null;
      return percent !== null
        ? t("chat.dictation.downloadingModelProgress", { percent: String(percent) })
        : t("chat.dictation.downloadingModel");
    }
    return t("chat.dictation.listening");
  };

  const FooterButton = (button: { id: string; label: string; icon: IconName; iconClass: string; class?: string; onPress: () => void }) => (
    <KeepFieldFocus class="shrink-0"><TooltipView
      testID={partID(button.id)}
      role="button"
      accessibilityLabel={button.label}
      onPress={button.onPress}
      tooltip={<TooltipContent>{button.label}</TooltipContent>}
      class={`${FOCUS_FILL} ${props.footerIconButtonClass} ${button.class ?? ""}`}
    >
      <Icon name={button.icon} class={button.iconClass} />
    </TooltipView></KeepFieldFocus>
  );

  const startHint = useKeyboardHint();
  const trigger = () => (
    <KeepFieldFocus><Tooltip
      testID={partID("tooltip")}
      open={startHint.open()}
      side="top"
      sideOffset={8}
      content={<TooltipLabelWithShortcut label={t("chat.dictation.start")} shortcut={props.dictationShortcut ?? ""} />}
    >
      <TooltipPressable
        testID={partID("start")}
        {...startHint.events}
        role="button"
        accessibilityLabel={t("chat.dictation.start")}
        accessibilityState={{ disabled: Boolean(props.disabled || isActive()) }}
        disabled={props.disabled || isActive()}
        onPress={startRecording}
        class={`${FOCUS_FILL} ${props.footerIconButtonClass}`}
      >
        <Icon name="mic" class={`${props.iconSizeClass} text-current`} />
      </TooltipPressable>
    </Tooltip></KeepFieldFocus>
  );

  const transcript = () =>
    status() === "failed" && view().partialTranscript ? (
      <Text testID={partID("transcript")} class="text-[14px] leading-[22px] md:text-[13.5px] md:leading-[20px] text-surface-foreground">
        {view().partialTranscript}
      </Text>
    ) : (
      <Text testID={partID("placeholder")} class="text-[14px] leading-[22px] md:text-[13.5px] md:leading-[20px] text-surface-muted-foreground">
        {placeholderText()}
      </Text>
    );

  const overlay = () => (
    <View
      testID={partID("overlay")}
      role="dialog"
      accessibilityLabel={t("chat.dictation.overlayAria")}
      class={`absolute inset-0 z-50 flex-col overflow-hidden ${props.isMobile ? "border border-edge shadow-[0_4px_16px_-4px_rgba(0,0,0,0.12)]" : ""}`}
      style={props.radius === undefined ? undefined : { borderRadius: Number.parseFloat(String(props.radius)) }}
    >
      {props.isMobile ? <View testID={partID("glass")} accessibilityElementsHidden class="pointer-events-none absolute inset-0 bg-oc-surface-floating" /> : null}
      {props.topAccessory}
      <ScrollableOverlay
        testID={partID("transcript-area")}
        ref={(ref) => {
          scroller = ref;
        }}
        onScroll={(event) => {
          followEnd = event.contentSize.height - event.offset.y - event.size.height <= FOLLOW_END_SLACK;
        }}
        outerClass="flex-1 min-h-0"
        class={`px-3 ${props.isMobile ? "pt-3.5 pb-2.5" : "pt-5 pb-2"}`}
        disableHorizontal
      >
        <View testID={partID("content")} onLayout={(event) => reportContentHeight(event.bounds.size.height)}>
          {transcript()}
          {status() === "failed" ? (
            <Text testID={partID("error")} class="mt-1 text-[12.5px] leading-[18px] text-status-error">
              {view().error || t("chat.dictation.failed")}
            </Text>
          ) : null}
          {status() === "recording" && view().error && !isModelDownloading() ? (
            <Text testID={partID("warning")} class="mt-1 text-[12.5px] leading-[18px] text-status-warning">
              {view().error ?? ""}
            </Text>
          ) : null}
        </View>
      </ScrollableOverlay>
      <View
        testID={partID("footer")}
        class={`shrink-0 flex-row items-center gap-x-3 ${props.footerPaddingClass}`}
        style={props.footerHeight ? { height: props.footerHeight } : undefined}
      >
        {status() === "recording" ? (
          <>
            <View accessibilityElementsHidden class="relative ms-1 size-1.5 shrink-0">
              <View testID={partID("recording-dot")} class={`size-1.5 rounded-full bg-status-error ${blinkDim() ? "opacity-40" : ""}`} />
            </View>
            <DictationWaveform subscribeLevel={props.dictation?.subscribeLevel ?? noLevels} class="h-4 min-w-0 flex-1" />
            <Text testID={partID("duration")} class="shrink-0 text-[12.5px] leading-[18px] tabular-nums text-surface-muted-foreground">
              {formatDuration(view().duration)}
            </Text>
          </>
        ) : status() === "uploading" ? (
          <Icon testID={partID("spinner")} name="loader-4" class="ms-1 h-4 w-4 animate-spin text-surface-muted-foreground" />
        ) : null}
        <View class={`ms-auto shrink-0 flex-row items-center ${props.isMobile ? "gap-x-1" : "gap-x-1.5 md:gap-x-3"}`}>
          {status() === "recording" ? (
            <>
              <FooterButton id="cancel" label={t("chat.dictation.cancel")} icon="close" iconClass={props.iconSizeClass} class="text-muted-foreground hover:text-foreground" onPress={cancel} />
              <FooterButton id="insert" label={t("chat.dictation.insert")} icon="check" iconClass={props.iconSizeClass} onPress={() => confirmWith("insert")} />
              <FooterButton id="send" label={t("chat.dictation.insertAndSend")} icon="send-plane-2" iconClass={props.sendIconSizeClass} class="text-primary hover:text-primary" onPress={() => confirmWith("send")} />
            </>
          ) : status() === "uploading" ? (
            <FooterButton id="cancel" label={t("chat.dictation.cancel")} icon="close" iconClass={props.iconSizeClass} class="text-muted-foreground hover:text-foreground" onPress={cancel} />
          ) : (
            <>
              <FooterButton id="discard" label={t("chat.dictation.discard")} icon="close" iconClass={props.iconSizeClass} class="text-muted-foreground hover:text-foreground" onPress={discard} />
              <FooterButton id="retry" label={t("chat.dictation.retry")} icon="refresh" iconClass={props.iconSizeClass} onPress={retry} />
              {view().partialTranscript.trim() ? (
                <FooterButton id="accept" label={t("chat.dictation.insert")} icon="check" iconClass={props.iconSizeClass} onPress={acceptPartial} />
              ) : null}
            </>
          )}
        </View>
      </View>
    </View>
  );

  return () =>
    shown() ? (
      <>
        {props.renderTrigger === false ? null : trigger()}
        {isActive() ? overlay() : null}
      </>
    ) : null;
}
