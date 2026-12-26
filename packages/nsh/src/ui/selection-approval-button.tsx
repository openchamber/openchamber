import { cleanup, effect, Image, inputModality, keymap, signal, Text, token, View } from "nsh";

import type { MobileCommentScope } from "@/components/chat/composer/comment/mobileCommentDraft";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import type { SelectionQuickReply } from "@/lib/selectionQuickReplies";
import type { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { getRuntimeKey } from "../state/runtime-switch";
import { cx } from "./class-names";
import { icons } from "./icons";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";
import { TOOLTIP_DELAY } from "./tooltip";

export type SelectionApprovalButtonProps = {
  reply: SelectionQuickReply;
  labeled?: boolean;
  mobile: boolean;
  getSelection: () => { markdownText: string; messageId: string | null; anchor: ChatQuoteAnchor | null } | null;
  onSuccess: () => void;
  getScope?: () => MobileCommentScope | null;
  addDraft?: ReturnType<typeof useInlineCommentDraftStore.getState>["addDraft"];
  focusInput?: () => void;
  holdPress?: (held: boolean) => void;
  testID?: string;
  class?: string;
};

const MOBILE = "flex-row max-w-full min-w-0 items-center gap-2 rounded-xl bg-foreground/[0.04] px-3 py-2.5 text-start text-sm font-medium leading-[17.5px] text-foreground transition-opacity duration-150 active:opacity-80";
const DESKTOP = "flex-row size-8 shrink-0 items-center justify-center rounded-full text-btn-ghost-fg hover:bg-btn-ghost-bg-hover focus-visible:bg-btn-ghost-bg-hover";

export function SelectionApprovalButton(props: SelectionApprovalButtonProps) {
  const label = () => props.reply.prompt.trim();
  const mobileFocusStyle = () => {
    const fill = token("interactive-hover");
    return { backgroundImage: `linear-gradient(${fill}, ${fill})` };
  };
  const tooltipOpen = signal(false);
  let hoverTimer: ReturnType<typeof setTimeout> | undefined;

  const closeTooltip = () => {
    if (hoverTimer !== undefined) clearTimeout(hoverTimer);
    hoverTimer = undefined;
    tooltipOpen.set(false);
  };
  cleanup(() => {
    if (hoverTimer !== undefined) clearTimeout(hoverTimer);
  });
  effect(() => {
    if (props.mobile) closeTooltip();
    else if (tooltipOpen()) return keymap.bind("escape", closeTooltip);
  });

  const approve = () => {
    const selection = props.getSelection();
    if (!selection?.markdownText || !label()) return;
    const target = props.getScope?.();
    if (!target || target.runtimeKey !== getRuntimeKey()) {
      toast.error(t("chat.textSelection.comment.attachFailed"));
      return;
    }

    const draftId = props.addDraft?.(
      { directory: target.directory, sessionKey: target.sessionKey },
      {
        source: "chat-quote",
        fileLabel: selection.messageId ?? "",
        startLine: 1,
        endLine: 1,
        code: selection.markdownText,
        language: "",
        text: label(),
        anchor: selection.anchor ?? undefined,
      },
    );
    if (!draftId) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }

    const focusInput = props.mobile ? undefined : props.focusInput;
    props.onSuccess();
    if (focusInput) queueMicrotask(focusInput);
  };

  return (
    <View
      testID={props.testID}
      role="button"
      focusable
      accessibilityLabel={label()}
      class={cx(props.mobile ? cx(MOBILE, props.labeled ? undefined : "justify-center") : DESKTOP, props.class)}
      focusVisibleStyle={props.mobile ? mobileFocusStyle() : undefined}
      onPress={(event) => {
        if (!props.mobile && event.clickCount > 0) closeTooltip();
        approve();
      }}
      onMouseEnter={props.mobile ? undefined : () => {
        if (hoverTimer !== undefined) clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => {
          hoverTimer = undefined;
          tooltipOpen.set(true);
        }, TOOLTIP_DELAY);
      }}
      onMouseLeave={props.mobile ? undefined : closeTooltip}
      onFocus={props.mobile ? undefined : () => {
        if (inputModality() === "keyboard") tooltipOpen.set(true);
      }}
      onBlur={props.mobile ? undefined : closeTooltip}
      onPressDown={props.mobile ? undefined : () => {
        props.holdPress?.(true);
        closeTooltip();
      }}
      onPressUp={props.mobile ? undefined : () => props.holdPress?.(false)}
      tooltip={props.mobile ? undefined : rowTooltip(label(), {
        open: tooltipOpen(),
        testID: props.testID ? `${props.testID}-tooltip` : undefined,
      })}
    >
      <Image src={icons[props.reply.icon]} accessibilityElementsHidden class={props.mobile ? "size-5 shrink-0 tint-current" : "size-4 shrink-0 tint-current"} />
      {props.mobile && props.labeled ? <Text class="min-w-0 shrink whitespace-nowrap truncate">{label()}</Text> : null}
    </View>
  );
}
