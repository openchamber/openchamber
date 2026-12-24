import { effect, Image, keymap, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { relativeTimeOf } from "@/components/references/referencePickerItems";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { ReviewCommentExcerpt } from "@/lib/api/types";
import type { ReviewDraftComment, ReviewPerson, ReviewThread } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { InlineCommentInput } from "./inline-comment-input";
import { icons } from "./icons";
import { Icon } from "./icon";
import { MarkdownSuggestionContext } from "./markdown-fences";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { Spinner } from "./spinner";
import { Textarea } from "./textarea";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type ReviewAvatarProps = {
  person: ReviewPerson | null;
  testID?: string;
};

export type ReviewDraftCardProps = {
  comment: ReviewDraftComment;
  review: ChangeRequestReview;
  excerpt: ReviewCommentExcerpt | null;
  fileLabel: string;
  maxWidth?: number;
  testID?: string;
};

export type ReviewThreadCardProps = {
  thread: ReviewThread;
  review: ChangeRequestReview;
  excerpt: ReviewCommentExcerpt | null;
  maxWidth?: number;
  testID?: string;
};

const CARD_CLASS = "w-full max-w-full overflow-hidden rounded-xl border border-interactive-border bg-surface-elevated font-sans shadow-none";
const HEADER_ACTION_CLASS = "h-5 w-5 shrink-0 flex-row items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground";
const OUTDATED_CLASS = "shrink-0 flex-row items-center rounded-full border border-edge px-1.5 text-[12px] leading-[17px] text-muted-foreground";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const cardStyle = (maxWidth: number | undefined) => (maxWidth ? { maxWidth: Math.max(200, Math.floor(maxWidth)) } : undefined);

export function ReviewAvatar(props: ReviewAvatarProps) {
  const failedUrl = signal<string | null>(null);
  const url = () => props.person?.avatarUrl ?? null;
  const showsImage = () => {
    const current = url();
    return current !== null && current !== "" && failedUrl() !== current;
  };
  return (
    <View
      testID={props.testID}
      class="size-4 shrink-0 flex-row items-center justify-center overflow-hidden rounded-full border border-edge bg-surface-elevated text-[12px] leading-[17px] text-muted-foreground"
    >
      {showsImage() ? (
        <Image
          src={url() ?? ""}
          accessibilityLabel=""
          class="size-full object-cover"
          onError={() => failedUrl.set(url())}
        />
      ) : (
        <Text>{(props.person?.login ?? "?").slice(0, 1).toUpperCase()}</Text>
      )}
    </View>
  );
}

function ReviewCommentBody(props: { body: string; excerpt: ReviewCommentExcerpt | null }) {
  return (
    <MarkdownSuggestionContext.Provider value={{ excerpt: props.excerpt }}>
      <SimpleMarkdownRenderer
        content={props.body}
        className="[&_img]:h-auto [&_img]:max-w-full"
        enableFileReferences={false}
        singleTilde
      />
    </MarkdownSuggestionContext.Provider>
  );
}

function HeaderAction(props: {
  label: string;
  disabled: boolean;
  onPress: () => void;
  testID?: string;
  children: JSX.Element;
}) {
  return (
    <Tooltip sideOffset={6} triggerClass="shrink-0 flex-row" content={<Text>{props.label}</Text>}>
      <TooltipPressable
        testID={props.testID}
        role="button"
        class={HEADER_ACTION_CLASS}
        disabled={props.disabled}
        onPress={props.onPress}
        accessibilityLabel={props.label}
        accessibilityState={{ disabled: props.disabled }}
      >
        {props.children}
      </TooltipPressable>
    </Tooltip>
  );
}

export function ReviewDraftCard(props: ReviewDraftCardProps) {
  const editing = signal(false);
  const busy = signal(false);

  const save = async (text: string) => {
    busy.set(true);
    const saved = await props.review.updateComment(props.comment.id, text);
    busy.set(false);
    if (saved) editing.set(false);
  };
  const remove = async () => {
    busy.set(true);
    await props.review.deleteComment(props.comment.id);
    busy.set(false);
  };

  return (
    <>
      {editing() ? (
        <InlineCommentInput
          testID={props.testID}
          initialText={props.comment.body}
          fileLabel={props.fileLabel}
          lineRange={props.comment.line === null ? undefined : { start: props.comment.startLine ?? props.comment.line, end: props.comment.line }}
          wholeFile={props.comment.line === null}
          isEditing
          band={false}
          saveLabel={t("inlineComment.actions.save")}
          saving={busy()}
          onSave={(text: string) => void save(text)}
          onCancel={() => editing.set(false)}
          maxWidth={props.maxWidth}
        />
      ) : (
        <View testID={props.testID} class={CARD_CLASS} style={cardStyle(props.maxWidth)}>
          <View class="flex-row items-center gap-1.5 px-3 pt-2">
            <ReviewAvatar testID={part(props.testID, "avatar")} person={props.comment.author} />
            <Text class="text-xs font-medium text-foreground">{t("review.card.you")}</Text>
            <View testID={part(props.testID, "pending")} class="me-auto flex-row rounded-full bg-status-warning-background px-1.5">
              <Text class="text-xs text-status-warning">{t("review.card.pending")}</Text>
            </View>
            {props.review.canWrite ? (
              <>
                <HeaderAction
                  testID={part(props.testID, "edit")}
                  label={t("inlineComment.actions.editComment")}
                  disabled={busy()}
                  onPress={() => editing.set(true)}
                >
                  <Image src={icons["pencil"]} accessibilityElementsHidden class="tint-current h-3 w-3" />
                </HeaderAction>
                <HeaderAction
                  testID={part(props.testID, "delete")}
                  label={t("inlineComment.actions.deleteComment")}
                  disabled={busy()}
                  onPress={() => void remove()}
                >
                  {busy() ? <Spinner class="size-3" /> : <Image src={icons["close"]} accessibilityElementsHidden class="tint-current h-3 w-3" />}
                </HeaderAction>
              </>
            ) : null}
          </View>
          <View testID={part(props.testID, "body")} class="px-3 pb-2 pt-1 text-sm leading-relaxed text-foreground">
            <ReviewCommentBody body={props.comment.body} excerpt={props.excerpt} />
          </View>
        </View>
      )}
    </>
  );
}

function CommentByline(props: { person: ReviewPerson | null; createdAt: string; now: number; testID?: string }) {
  const relative = () => relativeTimeOf(props.createdAt, props.now);
  const relativeText = () => {
    const value = relative();
    if (!value) return null;
    return value.key === "common.relative.justNow" ? t(value.key) : t(value.key, { count: value.count });
  };
  return (
    <>
      <ReviewAvatar testID={part(props.testID, "avatar")} person={props.person} />
      <Text class="shrink text-xs font-medium text-foreground">{props.person?.login ?? "—"}</Text>
      {relativeText() !== null ? (
        <Text testID={part(props.testID, "time")} class="min-w-0 shrink truncate whitespace-nowrap text-xs text-muted-foreground">
          {relativeText()}
        </Text>
      ) : null}
    </>
  );
}

export function ReviewThreadCard(props: ReviewThreadCardProps) {
  const open = signal(!props.thread.resolved);
  let shownResolved = props.thread.resolved;
  effect(() => {
    const resolved = props.thread.resolved;
    if (resolved === shownResolved) return;
    shownResolved = resolved;
    open.set(!resolved);
  });
  const replying = signal(false);
  const text = signal("");
  const busy = signal<"reply" | "resolve" | null>(null);
  const replyFocused = signal(false);
  const now = Date.now();

  const first = () => props.thread.comments[0];
  const replies = () => props.thread.comments.slice(1);

  const sendReply = async () => {
    const reply = props.review.reply;
    if (!text().trim() || busy() || !reply) return;
    busy.set("reply");
    const sent = await reply(props.thread.id, text());
    busy.set(null);
    if (sent) {
      text.set("");
      replying.set(false);
    }
  };
  const toggleResolved = async () => {
    const settle = props.review.setResolved;
    if (busy() || !settle) return;
    busy.set("resolve");
    await settle(props.thread.id, !props.thread.resolved);
    busy.set(null);
  };

  effect(() => {
    if (!replying() || !replyFocused()) return;
    return keymap.bind(
      { "mod+enter": () => void sendReply() },
      { when: "always" },
    );
  });

  const collapsed = () => {
    const comment = first();
    if (!comment) return null;
    const count = replies().length;
    return (
      <View
        testID={props.testID}
        role="button"
        class={cx(CARD_CLASS, "flex-row items-center gap-1.5 px-3 py-1.5 text-start text-xs text-muted-foreground hover:text-foreground")}
        style={cardStyle(props.maxWidth)}
        onPress={() => open.set(true)}
        accessibilityState={{ expanded: false }}
      >
        <Image src={icons["check"]} accessibilityElementsHidden class="tint-current size-3.5 shrink-0 text-status-success" />
        <Text class="shrink-0">{t("review.card.resolved")}</Text>
        <Text class="min-w-0 flex-1 truncate whitespace-nowrap">{`${comment.author?.login ?? "—"}: ${comment.body}`}</Text>
        {count > 0 ? (
          <Text class="shrink-0">{t(count === 1 ? "review.card.replies.one" : "review.card.replies.other", { count })}</Text>
        ) : null}
        {props.thread.outdated ? (
          <View testID={part(props.testID, "outdated")} class={OUTDATED_CLASS}>
            <Text>{t("review.card.outdated")}</Text>
          </View>
        ) : null}
        <Image src={icons["arrow-right-s"]} accessibilityElementsHidden class="tint-current size-3.5 shrink-0 rtl:rotate-180" />
      </View>
    );
  };

  const replyForm = () => (
    <View
      testID={part(props.testID, "reply-form")}
      class="flex-col gap-2 border-t border-interactive-border p-2"
      onFocusIn={() => replyFocused.set(true)}
      onFocusOut={() => replyFocused.set(false)}
    >
      <Textarea
        testID={part(props.testID, "reply-input")}
        value={text()}
        onChange={(next) => text.set(next)}
        onEscape={() => replying.set(false)}
        placeholder={t("references.picker.thread.replyPlaceholder")}
        accessibilityLabel={t("references.picker.thread.replyPlaceholder")}
        disabled={busy() !== null}
      />
      <View class="flex-row items-center justify-end gap-2">
        <Button
          testID={part(props.testID, "reply-cancel")}
          size="xs"
          variant="ghost"
          disabled={busy() !== null}
          onPress={() => replying.set(false)}
          label={t("references.picker.thread.cancel")}
        />
        <Button
          testID={part(props.testID, "reply-send")}
          size="xs"
          disabled={busy() !== null || !text().trim()}
          onPress={() => void sendReply()}
          accessibilityLabel={t("references.picker.thread.reply")}
        >
          {busy() === "reply" ? <Spinner class="size-3.5" /> : null}
          <Text>{t("references.picker.thread.reply")}</Text>
        </Button>
      </View>
    </View>
  );

  const actions = () => (
    <View testID={part(props.testID, "actions")} class="flex-row items-center gap-1 border-t border-interactive-border px-1.5 py-1">
      {props.thread.canReply && props.review.reply ? (
        <View
          testID={part(props.testID, "reply-open")}
          role="button"
          class="min-w-0 flex-1 flex-row px-1.5 text-start text-sm text-muted-foreground hover:text-foreground"
          onPress={() => replying.set(true)}
          accessibilityLabel={t("references.picker.thread.replyPlaceholder")}
        >
          <Text class="truncate whitespace-nowrap">{t("references.picker.thread.replyPlaceholder")}</Text>
        </View>
      ) : (
        <View class="flex-1" />
      )}
      <Tooltip sideOffset={6} content={<Text>{t("contextTooltips.diff.attachThread")}</Text>}>
        <Button
          testID={part(props.testID, "attach")}
          size="xs"
          variant="outline"
          onPress={() => props.review.attachThread(props.thread)}
          accessibilityLabel={t("review.action.attach")}
        >
          <Icon name="attachment-2" class="size-3.5" accessibilityElementsHidden />
          <Text>{t("review.action.attach")}</Text>
        </Button>
      </Tooltip>
      {props.thread.canResolve && props.review.setResolved ? (
        <Tooltip
          sideOffset={6}
          triggerClass="flex-row"
          content={<Text>{t(props.thread.resolved ? "contextTooltips.diff.unresolveThread" : "contextTooltips.diff.resolveThread")}</Text>}
        >
          <Button
            testID={part(props.testID, "resolve")}
            size="xs"
            variant="outline"
            disabled={busy() !== null}
            onPress={() => void toggleResolved()}
            accessibilityLabel={t(props.thread.resolved ? "references.picker.thread.unresolve" : "references.picker.thread.resolve")}
          >
            {busy() === "resolve" ? (
              <Spinner class="size-3.5" />
            ) : (
              <Icon name={props.thread.resolved ? "arrow-go-back" : "check"} accessibilityElementsHidden class="size-3.5" />
            )}
            <Text>{t(props.thread.resolved ? "references.picker.thread.unresolve" : "references.picker.thread.resolve")}</Text>
          </Button>
        </Tooltip>
      ) : null}
    </View>
  );

  const expanded = () => {
    const comment = first();
    if (!comment) return null;
    return (
      <View testID={props.testID} class={CARD_CLASS} style={cardStyle(props.maxWidth)}>
        <View class="flex-row items-center gap-1.5 px-3 pt-2">
          <CommentByline testID={part(props.testID, "byline")} person={comment.author} createdAt={comment.createdAt} now={now} />
          {props.thread.outdated ? (
            <View testID={part(props.testID, "outdated")} class={cx("ms-auto", OUTDATED_CLASS)}>
              <Text>{t("review.card.outdated")}</Text>
            </View>
          ) : null}
        </View>
        <View testID={part(props.testID, "body")} class="px-3 pb-2 pt-1 text-sm leading-relaxed text-foreground">
          <ReviewCommentBody body={comment.body} excerpt={props.excerpt} />
        </View>
        {replies().map((reply) => (
          <View testID={part(props.testID, `reply-${reply.id}`)} class="border-t border-interactive-border px-3 py-2">
            <View class="flex-row items-center gap-1.5">
              <CommentByline testID={part(props.testID, `reply-${reply.id}-byline`)} person={reply.author} createdAt={reply.createdAt} now={now} />
            </View>
            <View class="mt-1 ps-[1.375rem] text-sm leading-relaxed text-foreground">
              <ReviewCommentBody body={reply.body} excerpt={props.excerpt} />
            </View>
          </View>
        ))}
        {replying() ? replyForm() : actions()}
      </View>
    );
  };

  return <>{open() ? expanded() : collapsed()}</>;
}
