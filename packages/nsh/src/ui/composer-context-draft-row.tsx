import { computed, effect, signal, Text, untracked, View, type JSX } from "nsh";

import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { withAttachmentChips } from "./attachment-citation-chips";
import { cx } from "./class-names";
import { CommentTextEditor } from "./comment-text-editor";
import { firstLine, isTextNode, QUOTE_BAR_CLASS, ROW_ACTION_CLASS, SCREENSHOT_CHIP_CLASS, textDirection, type RowView } from "./composer-context-model";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";

type DraftRowProps = {
  draft: InlineCommentDraft;
  view: RowView;
  open: boolean;
  editsInPlace: boolean;
  phoneLayout: boolean;
  onToggle: () => void;
  onClose: () => void;
  onRemove: () => void;
  onSaveComment: (text: string) => boolean;
  composing: boolean;
  onComposeText: (text: string) => boolean;
  onComposeFinish: () => void;
  onComposeCancel: () => void;
  onFocusQuote: ((focused: boolean) => void) | null;
  onRevealQuote: (() => void) | null;
  onOpenSource: (() => void) | null;
  openSourceLabel: string;
  attachmentFilenames: readonly string[];
  onOpenScreenshot: (() => void) | null;
  onRemoveScreenshot: () => void;
  imagePaste: CommentImagePaste;
  testID?: string;
};

export function DraftRow(props: DraftRowProps) {
  const typedText = signal<string | null>(null);
  const editText = () => typedText() ?? props.view.comment;
  const editing = computed(() => props.open && (props.editsInPlace || props.composing) && props.view.editable);
  const writeThrough = () => editing() && props.composing;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  let settled = false;
  let composeRejected = false;
  let pressHoldsFocus = false;

  effect(() => {
    if (!editing()) return;
    settled = false;
    untracked(() => typedText.set(null));
  });

  const commitEdit = () => {
    if (settled) return;
    const text = editText();
    if (text !== props.view.comment && !props.onSaveComment(text)) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }
    settled = true;
    void props.imagePaste.attachCitedImages(text);
    props.onClose();
  };
  const cancelEdit = () => {
    settled = true;
    props.imagePaste.discardPastedImages();
    props.onClose();
  };
  const composeText = (text: string) => {
    if (props.onComposeText(text)) {
      typedText.set(null);
      composeRejected = false;
      return;
    }
    typedText.set(text);
    if (!composeRejected) toast.error(t("inlineComment.toast.noRoom"));
    composeRejected = true;
  };
  const finishComposing = () => {
    if (settled) return;
    const text = editText();
    if (text !== props.view.comment && !props.onComposeText(text)) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }
    settled = true;
    void props.imagePaste.attachCitedImages(text);
    props.onComposeFinish();
  };
  const cancelComposing = () => {
    settled = true;
    props.imagePaste.discardPastedImages();
    props.onComposeCancel();
  };
  const finish = () => (writeThrough() ? finishComposing() : commitEdit());
  const cancel = () => (writeThrough() ? cancelComposing() : cancelEdit());

  const hasComment = () => props.view.comment.trim().length > 0;
  const commentParts = computed<Array<string | JSX.Element>>(() => withAttachmentChips(firstLine(props.view.comment), props.attachmentFilenames, `row-${props.draft.id}`));
  const focusQuote = (focused: boolean) => props.onFocusQuote?.(focused);

  const holdFocus = () => {
    pressHoldsFocus = editing();
  };
  const releaseFocus = () => {
    pressHoldsFocus = false;
  };

  const actions = () => (
    <View
      testID={id("actions")}
      class={cx(
        "flex shrink-0 items-center gap-0.5 transition-opacity",
        !props.open && !props.phoneLayout && "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      <If when={props.onRevealQuote && !props.open}>
        <View
          testID={id("reveal")}
          role="button"
          class={ROW_ACTION_CLASS}
          tooltip={rowTooltip(t("chat.message.context.showQuoteSource"))}
          accessibilityLabel={t("chat.message.context.showQuoteSource")}
          onPress={() => props.onRevealQuote?.()}
        >
          <Icon name="arrow-up" class="h-3.5 w-3.5" />
        </View>
      </If>
      <View
        testID={id("remove")}
        role="button"
        class={ROW_ACTION_CLASS}
        tooltip={rowTooltip(t("chat.chatInput.contextPreview.remove"))}
        accessibilityLabel={t("chat.chatInput.contextPreview.remove")}
        onPress={() => {
          if (editing()) {
            settled = true;
            props.imagePaste.discardPastedImages();
          }
          props.onRemove();
        }}
      >
        <Icon name="close" class="h-3.5 w-3.5" />
      </View>
    </View>
  );

  return (
    <>
      <If when={!props.open}>
        <View
          testID={props.testID}
          class="group flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-sm hover:bg-interactive-hover pointer-coarse:h-9"
          role="button"
          accessibilityLabel={props.view.title}
          accessibilityState={{ expanded: false }}
          onPress={() => props.onToggle()}
          onMouseEnter={() => focusQuote(true)}
          onMouseLeave={() => focusQuote(false)}
        >
          <View class="h-4 w-[3px] shrink-0 rounded-full bg-primary/45" accessibilityElementsHidden />
          <Icon name={props.view.icon} class={cx("h-3.5 w-3.5 shrink-0 text-muted-foreground", props.view.iconClass)} />
          <If when={props.phoneLayout && props.onOpenSource}>
            <View
              testID={id("source")}
              role="button"
              class={cx("min-w-0 text-start", props.view.editable ? "max-w-[45%] shrink-0" : "flex-1")}
              accessibilityLabel={props.openSourceLabel}
              onPress={() => props.onOpenSource?.()}
            >
              <Text class="min-w-0 truncate text-muted-foreground underline-offset-2 hover:underline" style={{ direction: textDirection(props.view.snippet) }}>{props.view.snippet}</Text>
            </View>
          </If>
          <If when={!(props.phoneLayout && props.onOpenSource) && !(props.phoneLayout && hasComment())}>
            <Text
              testID={id("snippet")}
              class={cx("min-w-0 truncate text-muted-foreground", props.view.editable ? "max-w-[45%] shrink-0" : "flex-1")}
              style={{ direction: textDirection(props.view.snippet) }}
            >
              {props.view.snippet}
            </Text>
          </If>
          <If when={props.view.editable && hasComment()}>
            <View testID={id("comment")} class="flex min-w-0 flex-1 items-center overflow-hidden whitespace-pre text-foreground" style={{ direction: textDirection(firstLine(props.view.comment)) }}>
              <Each of={commentParts()} key="index">
                {(node, index) => {
                  const part = node();
                  if (!isTextNode(part)) return <View class="flex min-w-[2.5rem] shrink">{part}</View>;
                  return (
                    <Text class={cx("min-w-0 truncate whitespace-pre", index() < commentParts().length - 1 ? "shrink-0 max-w-[60%]" : "shrink")}>
                      {part}
                    </Text>
                  );
                }}
              </Each>
            </View>
          </If>
          <If when={props.view.editable && !hasComment()}>
            <Text testID={id("placeholder")} class="min-w-0 flex-1 truncate text-muted-foreground">
              {t("chat.textSelection.comment.placeholder")}
            </Text>
          </If>
          <If when={props.onOpenScreenshot && props.draft.screenshot}>
            <View accessibilityLabel={props.draft.screenshot}>
              <Icon testID={id("screenshot-icon")} name="image" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </View>
          </If>
          {actions()}
        </View>
      </If>
      <If when={props.open}>
        <View
          testID={props.testID}
          class="rounded-lg bg-oc-tile px-1.5 py-1.5"
          onFocusOut={() => {
            if (editing() && !pressHoldsFocus) finish();
          }}
          onMouseEnter={() => focusQuote(true)}
          onMouseLeave={() => focusQuote(false)}
        >
          <View
            testID={id("header")}
            class="flex min-w-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
            role="button"
            accessibilityLabel={props.view.title}
            accessibilityState={{ expanded: true }}
            onPress={() => (editing() ? finish() : props.onToggle())}
            onTouchStartCapture={holdFocus}
            onTouchEndCapture={releaseFocus}
            onTouchCancelCapture={releaseFocus}
          >
            <Icon name={props.view.icon} class={cx("ms-1.5 h-3.5 w-3.5 shrink-0", props.view.iconClass)} />
            <If when={props.onOpenSource}>
              <View
                testID={id("source")}
                role="button"
                class="min-w-0 flex-1 text-start"
                accessibilityLabel={props.openSourceLabel}
                onPress={() => props.onOpenSource?.()}
              >
                <Text class="min-w-0 truncate underline-offset-2 hover:underline">{props.view.title}</Text>
              </View>
            </If>
            <If when={!props.onOpenSource}>
              <Text testID={id("title")} class="min-w-0 flex-1 truncate">{props.view.title}</Text>
            </If>
            {actions()}
          </View>
          <If when={props.view.quote.trim()}>
            <View
              testID={id("quote")}
              role={props.onRevealQuote ? "button" : undefined}
              accessibilityLabel={props.onRevealQuote ? t("chat.message.context.showQuoteSource") : undefined}
              class={cx(
                "mx-1.5 mt-1 max-h-60 overflow-hidden text-muted-foreground",
                QUOTE_BAR_CLASS,
                props.onRevealQuote && "cursor-pointer hover:text-foreground",
              )}
              onPress={props.onRevealQuote ? () => props.onRevealQuote?.() : undefined}
              onTouchStartCapture={holdFocus}
              onTouchEndCapture={releaseFocus}
              onTouchCancelCapture={releaseFocus}
            >
              <Text class={cx("whitespace-pre-wrap break-words", props.view.mono ? "font-mono text-xs leading-5" : "text-sm")}>
                {props.view.quoteContent ?? props.view.quote}
              </Text>
            </View>
          </If>
          <If when={props.onOpenScreenshot && props.draft.screenshot}>
            {(screenshot) => (
              <View testID={id("screenshot")} class="group mx-1.5 mt-1.5 flex min-w-0 items-center gap-0.5">
                <View
                  testID={id("screenshot-chip")}
                  role="button"
                  class={SCREENSHOT_CHIP_CLASS}
                  accessibilityLabel={String(screenshot())}
                  onPress={() => props.onOpenScreenshot?.()}
                  onTouchStartCapture={holdFocus}
                  onTouchEndCapture={releaseFocus}
                  onTouchCancelCapture={releaseFocus}
                >
                  <FileTypeIcon filePath={String(screenshot())} class="h-[0.8421875rem] w-[0.8421875rem] shrink-0" />
                  <Text class="min-w-0 truncate leading-normal">{String(screenshot())}</Text>
                </View>
                <View
                  testID={id("remove-screenshot")}
                  role="button"
                  class={cx(ROW_ACTION_CLASS, "opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100")}
                  tooltip={rowTooltip(t("chat.chatInput.contextPreview.removeScreenshot"))}
                  accessibilityLabel={t("chat.chatInput.contextPreview.removeScreenshot")}
                  onPress={() => props.onRemoveScreenshot()}
                  onTouchStartCapture={holdFocus}
                  onTouchEndCapture={releaseFocus}
                  onTouchCancelCapture={releaseFocus}
                >
                  <Icon name="close" class="h-3.5 w-3.5" />
                </View>
              </View>
            )}
          </If>
          <If when={editing()}>
            <View testID={id("editor")} class="mx-1.5 mt-1.5">
              <CommentTextEditor
                value={editText()}
                onChange={(value: string) => (writeThrough() ? composeText(value) : typedText.set(value))}
                onSubmit={finish}
                onCancel={cancel}
                holdsFocus={() => pressHoldsFocus}
                enterSubmits
                imagePaste={props.imagePaste}
                placeholder={t("chat.textSelection.comment.placeholder")}
                aria-label={props.view.title}
                className="text-sm leading-5 text-foreground"
              />
            </View>
          </If>
          <If when={!editing() && props.view.comment.trim()}>
            <Text testID={id("comment")} class="mx-1.5 mt-1.5 whitespace-pre-wrap break-words text-sm text-foreground">
              {withAttachmentChips(props.view.comment, props.attachmentFilenames, `row-${props.draft.id}`)}
            </Text>
          </If>
        </View>
      </If>
    </>
  );
}
