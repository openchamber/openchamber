import { effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Input, Popover } from "nsh/base";

import { appendInlineText } from "@/components/chat/composer/text";
import { discardFieldDictations } from "@/lib/dictation/fieldDictation";

import { fieldDictating } from "../lib/dictation/field-recording";
import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { InlineDictationButton } from "./inline-dictation-button";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

const POPOVER_GAP_PX = 8;
const VIEWPORT_MARGIN_PX = 12;
const PLACE_BELOW_THRESHOLD_PX = 140;
const MAX_FIELD_HEIGHT_PX = 160;

const ACTION_CLASS = "size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground";
const DICTATION_BUTTON_CLASS = "size-8 shrink-0 items-center justify-center rounded-full hover:bg-interactive-hover focus-visible:bg-interactive-hover";
const GLASS = `relative bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`;

export type QuoteAnchorRect = { left: number; top: number; width: number; height: number; bottom: number };

export type ChatQuoteMarkPopoverProps = {
  anchorRect: QuoteAnchorRect;
  comment: string;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  onSave: (text: string) => boolean;
  onRemove: () => void;
  onHoverChange?: (hovered: boolean) => void;
  anchor?: ViewRef | null;
  emojiPicker?: JSX.Element;
  enterSubmits?: boolean;
  dictating?: boolean;
  stacked?: boolean;
  fieldKey?: string;
  testID?: string;
};

let fieldCounter = 0;

export function ChatQuoteMarkPopover(props: ChatQuoteMarkPopoverProps) {
  const draft = signal(untracked(() => props.comment));
  const focused = signal(false);
  const fieldKey = untracked(() => props.fieldKey ?? `chat-quote-comment:${++fieldCounter}`);
  const recording = fieldDictating(() => fieldKey);
  const dictating = () => props.dictating ?? recording();
  const stacked = () => props.stacked ?? false;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  effect(() => {
    if (!props.editing) return;
    const comment = props.comment;
    untracked(() => draft.set(comment));
  });

  effect(() => {
    if (props.editing) return () => discardFieldDictations(fieldKey);
  });

  const save = () => {
    if (dictating()) return;
    if (!props.onSave(draft().trim())) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }
    props.onEditingChange(false);
  };

  effect(() => {
    if (!props.editing || !focused()) return;
    const submitKey = (props.enterSubmits ?? true) ? "enter" : "mod+enter";
    return keymap.bind({ [submitKey]: save, escape: () => props.onEditingChange(false) }, { when: "always", overFocused: true });
  });

  const placeBelow = () => props.anchorRect.top < PLACE_BELOW_THRESHOLD_PX;

  const anchorView = (
    <View
      accessibilityElementsHidden
      class="pointer-events-none absolute"
      style={{ left: props.anchorRect.left, top: props.anchorRect.top, width: props.anchorRect.width, height: props.anchorRect.height }}
    />
  );

  const editor = () => (
    <View testID={part("editor")} class={`${GLASS} w-80 max-w-full rounded-3xl py-1 ps-4 pe-1`}>
      <View class={cx("items-end gap-x-2", stacked() || dictating() ? "flex-col" : "flex-row")}>
        {dictating() ? (
          <View class="min-h-8 w-full flex-row items-center gap-1">
            <InlineDictationButton
              statusClassName="me-auto"
              fieldKey={fieldKey}
              panelKey={fieldKey}
              showFailureToast={false}
              onTranscript={(text: string) => draft.set(appendInlineText(draft(), text))}
              buttonClassName={DICTATION_BUTTON_CLASS}
            />
          </View>
        ) : null}
        <Input
          testID={part("input")}
          multiline
          autoFocus
          value={draft()}
          onChange={({ value }) => draft.set(value)}
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          placeholder={t("chat.textSelection.comment.placeholder")}
          accessibilityLabel={t("chat.textSelection.comment.placeholder")}
          autoCorrect={false}
          autoCapitalize="none"
          class={cx(
            "min-w-0 bg-transparent py-1.5 text-[14px] leading-[20px] text-foreground placeholder:text-muted-foreground/60",
            stacked() ? "w-full pe-3" : "flex-1",
          )}
          style={{ maxHeight: MAX_FIELD_HEIGHT_PX }}
        />
        <View class="mb-0.5 flex-row items-center gap-2 self-end">
          {props.emojiPicker ?? null}
          {dictating() ? null : (
            <InlineDictationButton
              fieldKey={fieldKey}
              panelKey={fieldKey}
              showFailureToast={false}
              onTranscript={(text: string) => draft.set(appendInlineText(draft(), text))}
              buttonClassName={DICTATION_BUTTON_CLASS}
            />
          )}
          <Tooltip content={<Text>{t("chat.textSelection.comment.save")}</Text>}>
            <TooltipPressable
              testID={part("save")}
              role="button"
              accessibilityLabel={t("chat.textSelection.comment.save")}
              disabled={dictating()}
              onPress={save}
              class="size-8 shrink-0 items-center justify-center rounded-full bg-primary-base text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Icon name="check" class="size-4" />
            </TooltipPressable>
          </Tooltip>
        </View>
      </View>
    </View>
  );

  const viewer = () => (
    <View testID={part("viewer")} class={`${GLASS} max-w-[360px] flex-row items-start gap-1 rounded-2xl py-1 ps-3 pe-1`}>
      {props.comment ? (
        <Text testID={part("comment")} class="min-w-0 flex-1 whitespace-pre-wrap py-1 text-[14px] leading-[20px] text-foreground">{props.comment}</Text>
      ) : null}
      <View class={cx("shrink-0 flex-row items-center", !props.comment && "-ms-2")}>
        <Tooltip content={<Text>{t("chat.chatInput.contextPreview.edit")}</Text>}>
          <TooltipPressable testID={part("edit")} role="button" accessibilityLabel={t("chat.chatInput.contextPreview.edit")} onPress={() => props.onEditingChange(true)} class={ACTION_CLASS}>
            <Icon name="pencil" class="size-3.5" />
          </TooltipPressable>
        </Tooltip>
        <Tooltip content={<Text>{t("chat.chatInput.contextPreview.remove")}</Text>}>
          <TooltipPressable testID={part("remove")} role="button" accessibilityLabel={t("chat.chatInput.contextPreview.remove")} onPress={props.onRemove} class={ACTION_CLASS}>
            <Icon name="delete-bin" class="size-3.5" />
          </TooltipPressable>
        </Tooltip>
      </View>
    </View>
  );

  return (
    <Popover
      testID={props.testID}
      open
      anchor={props.anchor ?? null}
      trigger={props.anchor ? undefined : anchorView}
      placement={placeBelow() ? "bottom" : "top"}
      align="center"
      offset={POPOVER_GAP_PX}
      margin={VIEWPORT_MARGIN_PX}
      closeOnEscape={false}
      closeOnPressOutside={false}
      popupClass="z-50"
    >
      <View onMouseEnter={() => props.onHoverChange?.(true)} onMouseLeave={() => props.onHoverChange?.(false)}>{props.editing ? editor() : viewer()}</View>
    </Popover>
  );
}
