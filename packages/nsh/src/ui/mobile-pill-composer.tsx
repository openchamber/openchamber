import { effect, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { SourceControlProvider } from "@/lib/api/types";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import type { createMobileComposerShell } from "../mobile/composer-shell";
import { select } from "../state/bind";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { ComposerAttachmentControls } from "./composer-attachment-controls";
import type { ComposerTrackerPicker } from "./composer-attachment-controls";
import { Icon } from "./icon";
import { StopIcon } from "./stop-icon";
import { TooltipContent, TooltipView } from "./tooltip";

export type MobilePillComposerProps = {
  message: string;
  messageContent?: JSX.Element;
  sessionId: string | null;
  newSessionDraftOpen: boolean;
  hasContent: boolean;
  isVSCode: boolean;
  canAbort: boolean;
  canQueueFollowUp: boolean;
  footerIconButtonClass: string;
  iconSizeClass: string;
  sendIconSizeClass: string;
  stopIconSizeClass: string;
  topRow?: JSX.Element;
  attachments?: JSX.Element;
  bottomRow?: JSX.Element;
  /** Absent, the prompt tap calls `mobileShell.expand`, as React wires `onExpand={mobileShell.expand}`. */
  onExpand?: () => void;
  onPrimaryAction: () => void;
  onPickLocalFiles: () => void;
  onOpenGitHubPicker: () => void;
  repositoryProvider?: SourceControlProvider | null;
  trackerPickers?: readonly ComposerTrackerPicker[];
  onOpenAttachSheet: () => void;
  onStartDictation: () => void;
  onAbort: () => void;
  offline?: boolean;
  followUpBehavior?: "queue" | "steer";
  dictationSupported?: boolean;
  dictationShortcut?: string;
  testID?: string;
  /** The composer shell the caller owns (`createMobileComposerShell`, React `useMobileComposerShell`). */
  mobileShell?: ReturnType<typeof createMobileComposerShell>;
  /** Whether dictation is recording; forwarded to `mobileShell.onDictationActiveChange`, which expands and holds the composer. */
  dictationActive?: boolean;
  /** Whether a dictated message is on its way out; forwarded to `mobileShell.holdDictationSend` so the composer stays expanded until it lands. */
  dictationSendHeld?: boolean;
};

const RAISED =
  "inset-ring-[0.5px] inset-ring-black/14 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:inset-ring-white/8 dark:shadow-[0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25)]";

const SURFACE = `bg-oc-composer-background text-surface-foreground dark:text-surface-elevated-foreground ${RAISED}`;

const DISC = "size-7 items-center justify-center rounded-full";

const DISC_ACTIVE = `${DISC} bg-surface-foreground text-oc-composer-background dark:bg-surface-elevated-foreground`;

const DISC_IDLE = `${DISC} bg-oc-action-disc-idle text-muted-foreground`;

export function MobilePillComposer(props: MobilePillComposerProps) {
  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const dictationEnabled = select(useConfigStore, (state) => state.dictationEnabled);
  const offline = () => props.offline === true;
  const queuesFollowUp = () => (props.followUpBehavior ?? "queue") === "queue";
  const canPrimaryAction = () => props.hasContent && Boolean(props.sessionId || props.newSessionDraftOpen);
  const stopLabel = () => t(offline() ? "connection.unavailable.reconnectToStop" : "chat.chatInput.actions.stopGeneratingAria");
  const sendLabel = () => t(offline()
    ? "connection.unavailable.reconnectToSend"
    : props.canAbort && queuesFollowUp() ? "chat.chatInput.actions.queueMessageAria" : "chat.chatInput.actions.sendMessageAria");
  const showDictation = () => dictationEnabled() && !props.isVSCode && props.dictationSupported !== false;
  const rounded = () => (props.topRow || props.bottomRow ? "rounded-[20px]" : "rounded-full");
  const expand = () => (props.onExpand ?? props.mobileShell?.expand)?.();
  effect(() => {
    const active = props.dictationActive;
    if (active !== undefined) props.mobileShell?.onDictationActiveChange(active);
  });
  effect(() => {
    const held = props.dictationSendHeld;
    if (held !== undefined) props.mobileShell?.holdDictationSend(held);
  });

  return (
    <View testID={props.testID} class="flex-col">
      <View class={cx("min-w-0 flex-col", rounded())}>
        <View testID={testID("pill")} class={cx("min-w-0 flex-col", SURFACE, rounded())}>
          {props.topRow}
          {props.attachments}
          <View class="h-12 min-w-0 flex-row items-center gap-x-0.5 ps-2.5 pe-3.5">
            <View class="shrink-0 flex-row items-center">
              <ComposerAttachmentControls
                isVSCode={props.isVSCode}
                footerIconButtonClass={`${props.footerIconButtonClass} w-6`}
                iconSizeClass={props.iconSizeClass}
                handlePickLocalFiles={props.onPickLocalFiles}
                openGitHubPicker={props.onOpenGitHubPicker}
                repositoryProvider={props.repositoryProvider}
                trackerPickers={props.trackerPickers}
                onOpenMobileSheet={props.onOpenAttachSheet}
              />
            </View>
            <View testID={testID("prompt")} role="button" onPress={expand} class="h-full min-w-0 flex-1 flex-row items-center px-1.5">
              <Text class={cx("min-w-0 shrink truncate text-start text-[16px] leading-[23px]", props.message.trim() ? "text-foreground" : "text-muted-foreground/40")}>
                {props.message.trim()
                  ? props.messageContent ?? props.message
                  : props.sessionId || props.newSessionDraftOpen
                    ? t("chat.chatInput.placeholder.chatCompact")
                    : t("chat.chatInput.placeholder.selectSession")}
              </Text>
            </View>
            <View class="shrink-0 flex-row items-center gap-x-1">
              {offline() && (canPrimaryAction() || props.canAbort) ? (
                <Text testID={testID("offline")} class="w-24 text-[16px] leading-[23px] text-muted-foreground">
                  {canPrimaryAction() ? sendLabel() : t("connection.unavailable.reconnectToStop")}
                </Text>
              ) : null}
              {showDictation() ? (
                <TooltipView
                  testID={testID("dictation")}
                  role="button"
                  accessibilityLabel={t("chat.dictation.start")}
                  onPress={props.onStartDictation}
                  class={`rounded-md ${props.footerIconButtonClass}`}
                  tooltip={<TooltipContent side="top"><TooltipLabelWithShortcut label={t("chat.dictation.start")} shortcut={props.dictationShortcut} /></TooltipContent>}
                >
                  <Icon name="mic" class={props.iconSizeClass} />
                </TooltipView>
              ) : null}
              {props.canAbort ? (
                <View
                  testID={testID("stop")}
                  role="button"
                  accessibilityLabel={stopLabel()}
                  accessibilityState={{ disabled: offline() }}
                  disabled={offline()}
                  onPress={props.onAbort}
                  class={cx(props.footerIconButtonClass, !props.hasContent && "justify-end")}
                  tooltip={<TooltipContent side="top">{stopLabel()}</TooltipContent>}
                >
                  {props.hasContent ? (
                    <StopIcon class={cx(props.stopIconSizeClass, "text-status-error")} />
                  ) : (
                    <View testID={testID("stop-disc")} class={DISC_IDLE}>
                      <StopIcon class={cx(props.stopIconSizeClass, "text-status-error")} />
                    </View>
                  )}
                </View>
              ) : null}
              {canPrimaryAction() ? (
                <View
                  testID={testID("send")}
                  role="button"
                  accessibilityLabel={sendLabel()}
                  accessibilityState={{ disabled: offline() }}
                  disabled={offline()}
                  onPress={props.onPrimaryAction}
                  class={cx(props.footerIconButtonClass, "justify-end")}
                  tooltip={<TooltipContent side="top">{sendLabel()}</TooltipContent>}
                >
                  <View testID={testID("send-disc")} class={offline() ? DISC_IDLE : DISC_ACTIVE}>
                    <Icon
                      testID={testID(`send-icon-${!offline() && props.canQueueFollowUp && queuesFollowUp() ? "time" : "arrow-up"}`)}
                      name={!offline() && props.canQueueFollowUp && queuesFollowUp() ? "time" : "arrow-up"}
                      class={props.sendIconSizeClass}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          </View>
          {props.bottomRow}
        </View>
      </View>
    </View>
  );
}
