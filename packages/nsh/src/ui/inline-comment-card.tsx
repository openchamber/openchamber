import { cleanup, computed, inputModality, platform, signal, Text, View } from "nsh";

import { isWholeFileComment } from "@/components/comments/wholeFileComment";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

import { locale, t } from "../lib/i18n";
import { cx } from "./class-names";
import { Collapsible, CollapsibleTrigger } from "./collapsible";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type InlineCommentCardProps = {
  draft: InlineCommentDraft;
  onEdit: () => void;
  onDelete: () => void;
  className?: string;
  maxWidth?: number;
  forAgent?: boolean;
  editorContentWidth?: number;
  defaultExpanded?: boolean;
  testID?: string;
};

const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
const LONG_PRESS_DELAY = 600;
const LONG_PRESS_CLOSE_DELAY = 1600;
const META = "text-[12px] leading-[16px]";

function CommentAction(props: {
  action: "edit" | "delete";
  onPress: () => void;
  testID?: string;
}) {
  const label = () => {
    locale();
    return t(props.action === "edit" ? "inlineComment.actions.editComment" : "inlineComment.actions.deleteComment");
  };
  const override = signal<boolean | undefined>(undefined);
  const visible = signal(false);
  let closeTimer: number | undefined;
  cleanup(() => clearTimeout(closeTimer));
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      class="size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:bg-interactive-hover"
      onPress={() => {
        if (visible() || override() === true) override.set(false);
        props.onPress();
      }}
      delayLongPress={LONG_PRESS_DELAY}
      onLongPress={TOUCH ? () => {
        override.set(true);
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => override.set(undefined), LONG_PRESS_CLOSE_DELAY);
      } : undefined}
      onMouseEnter={() => override.set(undefined)}
      onFocus={() => override.set(inputModality() === "keyboard" ? true : undefined)}
      onBlur={() => override.set(undefined)}
      captureKeys={override() === true || (override() === undefined && visible()) ? ["escape"] : "none"}
      onKeyDown={(event) => {
        if (event.key === "Escape") override.set(false);
      }}
      tooltip={
        <TooltipContent
          testID={props.testID && `${props.testID}-tooltip`}
          side="top"
          sideOffset={6}
          open={override()}
          onOpenChange={visible.set}
        >
          <Text>{label()}</Text>
        </TooltipContent>
      }
    >
      <Icon name={props.action === "edit" ? "pencil" : "close"} class="size-3" />
    </View>
  );
}

export function InlineCommentCard(props: InlineCommentCardProps) {
  const expanded = signal(props.defaultExpanded ?? false);
  const part = (name: string) => props.testID && `${props.testID}-${name}`;
  const draft = () => props.draft;
  const wholeFile = computed(() => isWholeFileComment(draft()));
  const long = computed(() => draft().text.length > 150 || draft().text.split("\n").length > 3);
  const maxWidth = () => props.maxWidth ? Math.max(200, Math.floor(props.maxWidth)) : props.editorContentWidth;
  const fileLabel = () => {
    locale();
    return props.forAgent ? t("review.card.forAgent") : draft().fileLabel;
  };
  const range = () => {
    locale();
    if (wholeFile()) return t("inlineComment.range.wholeFile");
    const { startLine, endLine, side } = draft();
    const lines = t("inlineComment.range.lines", { start: startLine, end: endLine });
    return side ? `${lines} (${side})` : lines;
  };
  const changedLabel = () => {
    locale();
    return t("inlineComment.card.codeChanged");
  };
  const toggleLabel = () => {
    locale();
    return t(expanded() ? "inlineComment.actions.showLess" : "inlineComment.actions.showMore");
  };

  return (
    <View
      testID={props.testID}
      class={cx("w-full overflow-hidden rounded-xl border border-interactive-border bg-surface-elevated font-sans antialiased", props.className)}
      style={{ maxWidth: maxWidth() }}
    >
      <View class="flex-row items-center gap-1.5 px-3 pt-2">
        <If when={props.forAgent}>
          <Icon name="attachment-2" class="size-3.5 text-muted-foreground" />
        </If>
        <Text
          testID={part("file")}
          class={`min-w-0 max-w-[200px] shrink truncate font-medium text-foreground ${META}`}
          tooltip={draft().fileLabel ? <Text>{draft().fileLabel}</Text> : undefined}
        >
          {fileLabel()}
        </Text>
        <Text testID={part("separator")} class={`shrink-0 text-muted-foreground ${META}`}>{"•"}</Text>
        <Text testID={part("range")} class={cx(`me-auto text-muted-foreground ${META}`, wholeFile() ? "shrink-0" : "min-w-0 shrink truncate")}>
          {range()}
        </Text>
        <CommentAction testID={part("edit")} action="edit" onPress={props.onEdit} />
        <CommentAction testID={part("delete")} action="delete" onPress={props.onDelete} />
      </View>
      <If when={draft().changedCode !== undefined}>
        <View class="flex-row items-center gap-1.5 px-3 pt-1 text-status-warning">
          <Icon name="error-warning" class="size-3.5" />
          <Text testID={part("warning")} class={`min-w-0 shrink ${META}`}>{changedLabel()}</Text>
        </View>
      </If>
      <View class="px-3 pb-2 pt-1">
        <Collapsible open={expanded() || !long()} onOpenChange={expanded.set}>
          <If when={draft().text !== ""}>
            <Text testID={part("body")} class="whitespace-pre-wrap break-words text-[14px] leading-[22.75px] text-foreground" style={{ numberOfLines: long() && !expanded() ? 3 : 0 }}>
              {draft().text}
            </Text>
          </If>
          <If when={long()}>
            <CollapsibleTrigger
              testID={part("toggle")}
              accessibilityLabel={toggleLabel()}
              class={`mt-1 h-6 justify-start gap-1.5 rounded-[6px] px-0 py-0 font-medium text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover focus-visible:ring-0 ${META}`}
            >
              <Icon name={expanded() ? "arrow-up-s" : "arrow-down-s"} class="me-1 size-3" />
              <Text>{toggleLabel()}</Text>
            </CollapsibleTrigger>
          </If>
        </Collapsible>
      </View>
    </View>
  );
}
