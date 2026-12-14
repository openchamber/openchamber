import { signal, untracked } from "nsh";
import type { JSX } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { AssistantCopyButton } from "./assistant-copy-button";
import { Button } from "./button";
import { CopyMessageLinkButton } from "./copy-message-link-button";
import { Icon } from "./icon";
import { MessageExtraActionButtons } from "./message-extra-action-buttons";
import { Tooltip } from "./tooltip";
import { select } from "../state/bind";
import { t } from "../lib/i18n";

export type ChatSurfaceMode = "default" | "mini-chat" | "peek";

export type MessageExtraAction = {
  id: string;
  label: string;
  icon: JSX.Element;
  onSelect: () => void;
};

export type MessageTTS = {
  isPlaying: boolean;
  play: (text: string) => Promise<void>;
  stop: () => void;
};

export type AssistantMessageActionButtonsProps = {
  hasCopyableText: boolean;
  isTouchContext: boolean;
  onCopyMessage?: () => void | boolean | Promise<void | boolean>;
  onCopyLink?: () => void;
  reviewTransferAction?: {
    ariaLabel: string;
    tooltip: string;
    onClick: () => void | Promise<void>;
  };
  onShareImage: () => Promise<void>;
  ttsText: string;
  ttsReadingKey?: string;
  extraActions?: MessageExtraAction[];
  chatSurfaceMode?: ChatSurfaceMode;
  tts?: MessageTTS;
  testID?: string;
};

const ICON_BUTTON =
  "h-6 w-6 bg-transparent hover:bg-transparent active:bg-transparent focus-visible:bg-transparent focus-visible:ring-2 focus-visible:ring-ring";

const providerLabel = (provider: string) =>
  provider === "browser" ? "Browser" : provider === "openai" ? "OpenAI" : provider === "openai-compatible" ? "Custom" : "Say";

export function AssistantMessageActionButtons(props: AssistantMessageActionButtonsProps) {
  const isSharing = signal(false);
  const isTransferringReview = signal(false);
  const showMessageTTSButtons = select(useConfigStore, (state) => state.showMessageTTSButtons);
  const voiceProvider = select(useConfigStore, (state) => state.voiceProvider);
  const fullSurface = () => (props.chatSurfaceMode ?? "default") !== "mini-chat";
  const isTTSPlaying = () => props.tts?.isPlaying ?? false;
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const shareImage = async () => {
    if (untracked(isSharing) || !props.hasCopyableText) return;
    isSharing.set(true);
    try {
      await props.onShareImage();
    } finally {
      isSharing.set(false);
    }
  };

  const transferReview = async () => {
    const action = props.reviewTransferAction;
    if (!action || untracked(isTransferringReview) || !props.hasCopyableText) return;
    isTransferringReview.set(true);
    try {
      await action.onClick();
    } finally {
      isTransferringReview.set(false);
    }
  };

  const readAloudTooltip = () => {
    if (isTTSPlaying()) return t("chat.messageBody.tts.stopSpeaking");
    return t("chat.messageBody.tts.readAloudWithProvider", { provider: providerLabel(voiceProvider()) });
  };

  const toggleTTS = () => {
    const tts = props.tts;
    if (!tts) return;
    if (tts.isPlaying) {
      tts.stop();
      return;
    }
    if (props.ttsText.trim()) void tts.play(props.ttsText);
  };

  const iconButton = (options: {
    id: string;
    label?: string;
    tooltip: string;
    disabled?: boolean;
    dimmed?: boolean;
    class?: string;
    onPress: () => void;
    icon: JSX.Element;
  }) => (
    <Tooltip testID={partID(`${options.id}-tooltip`)} sideOffset={6} content={options.tooltip}>
      <Button
        testID={partID(options.id)}
        size="icon"
        variant="ghost"
        disabled={options.disabled}
        accessibilityLabel={options.label}
        class={`${ICON_BUTTON} ${options.class ?? "text-muted-foreground hover:text-foreground"} ${options.dimmed ? "opacity-50" : ""}`}
        onPress={options.onPress}
      >
        {options.icon}
      </Button>
    </Tooltip>
  );

  return () => (
    <>
      {props.onCopyLink ? <CopyMessageLinkButton onCopyLink={props.onCopyLink} /> : null}
      {props.onCopyMessage ? (
        <AssistantCopyButton hasCopyableText={props.hasCopyableText} isTouchContext={props.isTouchContext} onCopyMessage={props.onCopyMessage} />
      ) : null}
      {props.reviewTransferAction && fullSurface()
        ? iconButton({
            id: "review-transfer",
            label: props.reviewTransferAction.ariaLabel,
            tooltip: props.reviewTransferAction.tooltip,
            disabled: isTransferringReview() || !props.hasCopyableText,
            dimmed: !props.hasCopyableText || isTransferringReview(),
            onPress: () => void transferReview(),
            icon: isTransferringReview() ? <Icon name="loader-4" class="h-3 w-3 animate-spin" /> : <Icon name="arrow-left-right" class="h-3 w-3" />,
          })
        : null}
      {fullSurface()
        ? iconButton({
            id: "share-image",
            tooltip: isSharing() ? t("chat.messageBody.actions.savingImage") : t("chat.messageBody.actions.saveAsImage"),
            disabled: isSharing() || !props.hasCopyableText,
            dimmed: !props.hasCopyableText || isSharing(),
            onPress: () => void shareImage(),
            icon: isSharing() ? <Icon name="loader-4" class="h-3 w-3 animate-spin" /> : <Icon name="image-download" class="h-3 w-3" />,
          })
        : null}
      {fullSurface() && showMessageTTSButtons() && props.hasCopyableText
        ? iconButton({
            id: "tts",
            label: isTTSPlaying() ? t("chat.messageBody.tts.stopSpeaking") : t("chat.messageBody.tts.readAloud"),
            tooltip: readAloudTooltip(),
            class: isTTSPlaying() ? "text-primary-text" : "text-muted-foreground hover:text-foreground",
            onPress: toggleTTS,
            icon: <Icon name="volume-up" class={`h-3 w-3 ${isTTSPlaying() ? "text-primary-text" : ""}`} />,
          })
        : null}
      {fullSurface() ? <MessageExtraActionButtons actions={props.extraActions} /> : null}
    </>
  );
}
