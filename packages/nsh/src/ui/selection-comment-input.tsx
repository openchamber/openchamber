import { effect, signal, Text, untracked, View } from "nsh";
import { Button } from "nsh/base";
import type { ViewRef } from "nsh";
import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import { appendInlineText } from "@/components/chat/composer/text";
import { attachSelectionCommentEditor, deliverSelectionCommentText } from "@/components/chat/message/selectionCommentDictation";

import { fieldDictating } from "../lib/dictation/field-recording";
import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { CommentTextEditor } from "./comment-text-editor";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { InlineDictationButton } from "./inline-dictation-button";
import { Tooltip } from "./tooltip";
import { scaled } from "./root-size";

export type SelectionCommentInputProps = {
  value: string;
  onChange: (value: string) => void;
  fieldKey: string;
  onSubmit: () => void;
  onCancel: () => void;
  imagePaste: CommentImagePaste;
  opening: boolean;
  dictating?: boolean;
  onTranscript?: (text: string) => void;
  attachEditor?: (fieldKey: string, insert: (text: string) => void) => () => void;
  testID?: string;
};

const LINE_HEIGHT = 20;
const FIELD_PADDING = 12;

export const commentSendRow = (dictating: boolean, stacked: boolean): string => {
  if (stacked) return dictating ? "row-start-3" : "row-start-2";
  return dictating ? "row-start-2" : "row-start-1";
};

const GLASS = `bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`;

export function SelectionCommentInput(props: SelectionCommentInputProps) {
  const wraps = signal(false);
  let box: ViewRef | null = null;
  let pressingDictation = false;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  effect(() => {
    if (!props.value) wraps.set(false);
  });

  effect(() => {
    const attach = props.attachEditor ?? attachSelectionCommentEditor;
    const key = props.fieldKey;
    return untracked(() =>
      attach(key, (text) => {
        props.onChange(appendInlineText(props.value, text));
      }),
    );
  });

  const recording = fieldDictating(() => props.fieldKey);
  const dictating = () => props.dictating ?? recording();

  effect(() => {
    const fieldLayout = `${props.value}${String(dictating())}${String(wraps())}`;
    if (fieldLayout) untracked(() => box?.animateLayout({ type: "spring", springDamping: 1, duration: 294 }));
  });

  const hasText = () => props.value.trim() !== "";
  const stacked = () => wraps() && props.value !== "";
  const attach = () => {
    if (!dictating()) props.onSubmit();
  };
  const releaseDictation = () => setTimeout(() => { pressingDictation = false; }, 0);
  const transcriptOf = (key: string) => (text: string) => deliverSelectionCommentText(key, text);

  return (
    <View
      testID={props.testID}
      class={cx(
        "relative w-80 max-w-full transition-[opacity,transform] duration-200 ease-out",
        props.opening ? "translate-y-[4px] opacity-0" : "translate-y-0 opacity-100",
      )}
    >
      <Tooltip triggerClass="z-10" content={<Text>{t("inlineComment.actions.cancel")}</Text>}>
        <Button
          testID={part("cancel")}
          role="button"
          onPress={() => props.onCancel()}
          disabled={!hasText()}
          accessibilityElementsHidden={!hasText()}
          accessibilityLabel={t("inlineComment.actions.cancel")}
          class={cx(
            GLASS,
            "absolute -start-1 -top-1 z-10 size-5 items-center justify-center rounded-full text-muted-foreground transition-[opacity,transform,color] duration-150 hover:text-foreground",
            hasText() ? "scale-100 opacity-100" : "pointer-events-none scale-75 opacity-0",
          )}
        >
          <Icon name="close" class="size-3" />
        </Button>
      </Tooltip>
      <View
        ref={(node) => {
          box = node;
        }}
        class={cx(GLASS, "grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-x-2 rounded-3xl py-1 ps-4 pe-1")}
      >
        <View
          class={cx("col-start-1", dictating() ? "row-start-2" : "row-start-1", stacked() ? "col-span-full pe-3" : dictating() && "col-span-2")}
          onLayout={(event) => {
            if (props.value && !untracked(wraps) && event.bounds.size.height - scaled(FIELD_PADDING) > scaled(LINE_HEIGHT) * 1.5) wraps.set(true);
          }}
        >
          <CommentTextEditor
            testID={part("text")}
            value={props.value}
            onChange={props.onChange}
            onSubmit={attach}
            onCancel={props.onCancel}
            enterSubmits
            holdsFocus={() => pressingDictation}
            imagePaste={props.imagePaste}
            placeholder={t("chat.textSelection.comment.placeholder")}
            className="py-1.5 text-sm leading-5 text-foreground"
          />
        </View>
        <View
          onTouchStartCapture={() => { pressingDictation = true; }}
          onTouchEndCapture={releaseDictation}
          onTouchCancelCapture={releaseDictation}
          class={cx(
            "mb-0.5 min-w-0 flex-row items-center gap-1",
            dictating() ? "col-span-full row-start-1 min-h-8" : cx("col-start-2", stacked() ? "row-start-2" : "row-start-1"),
          )}
        >
          <InlineDictationButton
            fieldKey={props.fieldKey}
            panelKey={props.fieldKey}
            showFailureToast={false}
            onTranscript={props.onTranscript ?? transcriptOf(props.fieldKey)}
            statusClassName="me-auto"
            buttonClassName="size-8 items-center justify-center rounded-full hover:bg-interactive-hover"
          />
        </View>
        <Tooltip triggerClass={cx("col-start-3 mb-0.5", commentSendRow(dictating(), stacked()))} content={<Text>{t("chat.textSelection.comment.attach")}</Text>}>
          <Button
            testID={part("attach")}
            role="button"
            onPress={attach}
            disabled={dictating()}
            accessibilityLabel={t("chat.textSelection.comment.attach")}
            class="h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-base text-primary-foreground transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            <Icon name="attachment-2" class="h-4 w-4" />
          </Button>
        </Tooltip>
      </View>
    </View>
  );
}
