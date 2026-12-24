import { Image, openUrl, platform, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { commentDraft, commentDraftKey, forgetCommentDraft, rememberCommentDraft } from "@/components/references/referenceCommentDrafts";
import { REFERENCE_META_TEXT, relativeTimeOf } from "@/components/references/referencePickerItems";
import type {
  ReferenceCommentItem,
  ReferenceCommentThread,
  ReferenceCommitGroup,
  ReferenceReferenceItem,
  ReferenceTimelineEntry,
} from "@/components/references/referenceTimeline";
import type { ReviewActionsTarget } from "@/components/references/ReferenceReviews";
import type { EmojiShortcodes } from "@/lib/emoji/shortcodes";
import type { RepositoryLinkContext } from "@/lib/source-control/repositoryLinks";
import { joinProjectPath } from "@/lib/source-control/projectPath";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MarkdownSuggestionContext } from "./markdown-fences";
import { ReferenceMarkdownContext } from "./collapsed-body";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { ReferenceMarkdownEditor } from "./reference-markdown-editor";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";

export type ReferenceThreadActions = {
  reply?: (threadId: string, body: string) => Promise<boolean>;
  setResolved?: (threadId: string, resolved: boolean) => Promise<boolean>;
  setAnswer?: (threadId: string, answer: boolean) => Promise<boolean>;
  reviews?: ReviewActionsTarget;
};

export type ReferenceCommentActions = {
  update: (comment: ReferenceCommentItem, body: string) => Promise<void>;
  remove: (comment: ReferenceCommentItem) => Promise<void>;
};

export type ScopedCommentActions = ReferenceCommentActions & { draftScope: string };

export type ReferenceLinks = {
  repository: RepositoryLinkContext | null;
  directory: string | null;
  issuePrefix: string;
  changeRequestPrefix: string;
};

export type ReferenceCommentsProps = {
  entries: ReferenceTimelineEntry[];
  now: number;
  onAttachComment?: (comment: ReferenceCommentItem) => void;
  threadActions?: ReferenceThreadActions;
  commentActions?: ScopedCommentActions;
  links?: ReferenceLinks;
  rewriteMarkdown?: (markdown: string) => string;
  emojiShortcodesOf?: (markdown: string) => EmojiShortcodes | null;
  openLink?: (url: string) => void;
  testID?: string;
};

type Shared = {
  now: number;
  links: ReferenceLinks;
  rewriteMarkdown?: (markdown: string) => string;
  emojiShortcodesOf?: (markdown: string) => EmojiShortcodes | null;
  openLink: (url: string) => void;
  onAttachComment?: (comment: ReferenceCommentItem) => void;
  threadActions?: ReferenceThreadActions;
  commentActions?: ScopedCommentActions;
};

const NO_LINKS: ReferenceLinks = { repository: null, directory: null, issuePrefix: "#", changeRequestPrefix: "#" };
const touch = platform.idiom === "phone" || platform.idiom === "pad";

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const THREAD_ACTION_CLASS = cx("h-6 px-1.5 hover:bg-transparent hover:text-foreground", REFERENCE_META_TEXT);
const COMMENT_MENU_BUTTON_CLASS = cx(
  "size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-interactive-hover hover:text-foreground focus-visible:opacity-100",
  touch ? "opacity-100" : "opacity-0",
);
const OUTDATED_CLASS = cx("flex-row items-center rounded-full border border-edge px-1.5 text-muted-foreground", MICRO);

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const isConversationComment = (comment: ReferenceCommentItem): boolean => (
  comment.id !== undefined && !comment.location && !comment.context
);

const relativeLabel = (iso: string | null, now: number) => {
  const relative = relativeTimeOf(iso, now);
  if (!relative) return null;
  return relative.key === "common.relative.justNow" ? t(relative.key) : t(relative.key, { count: relative.count ?? 0 });
};

function Spin(props: { class?: string }) {
  return <Icon name="loader-4" class={cx("size-3.5 animate-spin", props.class)} />;
}

function useCommentMenu(comment: ReferenceCommentItem, actions: ScopedCommentActions | undefined, revealClass: string, testID?: string) {
  const confirmDialog = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part(testID, "confirm"));
  const editing = signal<{ key: string; text: string } | null>(null);
  const busy = signal<"save" | "delete" | null>(null);
  let writing = false;
  const draftKey = () => commentDraftKey(actions?.draftScope ?? "", comment.id);
  const draft = () => {
    const current = editing();
    return current?.key === draftKey() ? current.text : null;
  };
  const setDraft = (text: string | null) => editing.set(text === null ? null : { key: draftKey(), text });
  const closeEditor = () => {
    forgetCommentDraft(draftKey());
    setDraft(null);
  };
  const conversation = actions !== undefined && isConversationComment(comment);
  const canUpdate = conversation && comment.canUpdate !== false;
  const canDelete = conversation && comment.canDelete !== false;
  const changed = () => {
    const text = draft();
    return text !== null && text.trim().length > 0 && text !== comment.body;
  };

  const save = async () => {
    const text = draft();
    if (!actions || !changed() || text === null || writing) return;
    writing = true;
    busy.set("save");
    try {
      await actions.update(comment, text);
      forgetCommentDraft(draftKey());
      setDraft(null);
    } catch (error) {
      toast.error(t("sourceBoard.comment.saveFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      writing = false;
      busy.set(null);
    }
  };

  const remove = async () => {
    if (!actions || !canDelete || writing) return;
    const confirmed = await confirmDialog.confirm({
      title: t("sourceBoard.comment.deleteTitle"),
      message: t("sourceBoard.comment.deleteMessage"),
      action: t("sourceBoard.comment.deleteAction"),
      destructive: true,
    });
    if (!confirmed) return;
    writing = true;
    busy.set("delete");
    try {
      await actions.remove(comment);
    } catch (error) {
      toast.error(t("sourceBoard.comment.deleteFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      writing = false;
      busy.set(null);
    }
  };

  const menu = canUpdate || canDelete ? (
    <View class="flex-row">
      <DropdownMenu
        align="end"
        contentClass="w-40"
        testID={part(testID, "menu")}
        trigger={(
          <View tooltip={rowTooltip(t("sourceBoard.comment.actions"))} class="flex-row">
            <View
              testID={part(testID, "menu-trigger")}
              role="button"
              accessibilityLabel={t("sourceBoard.comment.actions")}
              disabled={busy() !== null}
              class={cx(COMMENT_MENU_BUTTON_CLASS, revealClass)}
            >
              {busy() === "delete" ? <Spin /> : <Icon name="more" class="size-3.5" />}
            </View>
          </View>
        )}
      >
        {canUpdate ? (
          <DropdownMenuItem testID={part(testID, "edit")} onSelect={() => setDraft(commentDraft(draftKey()) ?? comment.body)}>
            <Icon name="edit" class="me-1 size-3.5" />
            <Text>{t("sourceBoard.comment.edit")}</Text>
          </DropdownMenuItem>
        ) : null}
        {canDelete ? (
          <DropdownMenuItem testID={part(testID, "delete")} onSelect={() => void remove()}>
            <Icon name="delete-bin" class="me-1 size-3.5" />
            <Text>{t("sourceBoard.comment.delete")}</Text>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenu>
      {confirmDialog.dialog}
    </View>
  ) : null;

  const editor = () => {
    const text = draft();
    if (text === null) return null;
    return (
      <View testID={part(testID, "editor")} class="mt-2 gap-2">
        <ReferenceMarkdownEditor
          value={text}
          onChange={(next: string) => {
            rememberCommentDraft(draftKey(), next);
            setDraft(next);
          }}
          onSubmit={() => void save()}
          onCancel={closeEditor}
          placeholder={t("sourceBoard.comment.edit")}
          disabled={busy() !== null}
          autoFocus
          aria-label={t("sourceBoard.comment.edit")}
        />
        <View class="flex-row items-center justify-end gap-2">
          <Button testID={part(testID, "edit-cancel")} size="sm" variant="ghost" onPress={closeEditor} disabled={busy() !== null} label={t("sourceBoard.comment.cancel")} />
          <Button testID={part(testID, "edit-save")} size="sm" onPress={() => void save()} disabled={!changed() || busy() !== null}>
            {busy() === "save" ? <Spin /> : null}
            <Text>{t("sourceBoard.comment.save")}</Text>
          </Button>
        </View>
      </View>
    );
  };

  return { menu, editor };
}

function Avatar(props: { author: string | null; avatarUrl: string | null; class: string; testID?: string }) {
  const broken = signal<string | null>(null);
  return (
    <View
      testID={props.testID}
      class={cx("shrink-0 items-center justify-center overflow-hidden rounded-full border border-edge bg-surface-elevated text-muted-foreground", MICRO, props.class)}
    >
      {() => {
        const url = props.avatarUrl;
        return url && broken() !== url ? (
          <Image src={url} accessibilityElementsHidden class="size-full" style={{ objectFit: "cover" }} onError={() => broken.set(url)} />
        ) : (
          <Text>{(props.author ?? "?").slice(0, 1).toUpperCase()}</Text>
        );
      }}
    </View>
  );
}

function CommentBody(props: { comment: ReferenceCommentItem; shared: Shared; testID?: string }) {
  const around = ReferenceMarkdownContext();
  const links = () => (props.shared.links === NO_LINKS ? around().links ?? NO_LINKS : props.shared.links);
  const shown = () => {
    const rewrite = props.shared.rewriteMarkdown ?? around().rewrite;
    return rewrite ? rewrite(props.comment.body) : props.comment.body;
  };
  return () =>
    shown().trim() ? (
      <MarkdownSuggestionContext.Provider value={props.comment.location ? { excerpt: props.comment.excerpt ?? null } : null}>
        <SimpleMarkdownRenderer
          testID={props.testID}
          content={shown()}
          className="mt-1"
          enableFileReferences={false}
          allowRawHtml
          singleTilde
          repositoryLinks={links().repository}
          emojiShortcodes={props.shared.emojiShortcodesOf?.(shown()) ?? null}
          directory={links().directory}
          onLinkPress={around().openLink}
        />
      </MarkdownSuggestionContext.Provider>
    ) : null;
}

function CommentRowActions(props: {
  comment: ReferenceCommentItem;
  onAttachComment?: (comment: ReferenceCommentItem) => void;
  menu: JSX.Element;
  revealClass: string;
  testID?: string;
}) {
  if (!props.onAttachComment && !props.menu) return null;
  return (
    <View class="ms-auto flex-row items-center gap-1">
      {props.onAttachComment ? (
        <View tooltip={rowTooltip(t("contextTooltips.tracker.attachComment"))} class="flex-row">
          <View
            testID={part(props.testID, "attach")}
            role="button"
            onPress={() => props.onAttachComment?.(props.comment)}
            class={cx("flex-row items-center gap-1 transition-opacity hover:text-foreground focus-visible:opacity-100", touch ? "opacity-100" : "opacity-0", props.revealClass)}
          >
            <Icon name="attachment-2" class="size-3.5" />
            <Text>{t("gitView.pr.actions.sendToAgent")}</Text>
          </View>
        </View>
      ) : null}
      {props.menu}
    </View>
  );
}

function ReplyEntry(props: { reply: ReferenceCommentItem; shared: Shared; testID?: string }) {
  const reveal = "group-hover/reply:opacity-100";
  const { menu, editor } = useCommentMenu(props.reply, props.shared.commentActions, reveal, props.testID);
  const relative = () => relativeLabel(props.reply.createdAt, props.shared.now);
  return (
    <View testID={props.testID} class="group/reply min-w-0">
      <View class={cx("min-w-0 flex-row items-center gap-1.5", META, REFERENCE_META_TEXT)}>
        <Avatar author={props.reply.author} avatarUrl={props.reply.avatarUrl} class="size-4" />
        <Text class="font-medium text-muted-foreground">{props.reply.author ?? "—"}</Text>
        {relative() ? <Text>{relative()}</Text> : null}
        <CommentRowActions
          testID={props.testID}
          comment={props.reply}
          onAttachComment={props.shared.onAttachComment}
          menu={menu}
          revealClass={reveal}
        />
      </View>
      {() => editor() ?? <CommentBody testID={part(props.testID, "body")} comment={props.reply} shared={props.shared} />}
    </View>
  );
}

function ThreadAction(props: { label: string; tooltip: string; icon: JSX.Element; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <View tooltip={rowTooltip(props.tooltip)} class="flex-row">
      <Button testID={props.testID} size="xs" variant="ghost" class={THREAD_ACTION_CLASS} onPress={props.onPress} disabled={props.disabled}>
        {props.icon}
        <Text>{props.label}</Text>
      </Button>
    </View>
  );
}

function ThreadRest(props: {
  comment: ReferenceCommentItem;
  thread: ReferenceCommentThread;
  body: () => JSX.Element;
  editing: () => boolean;
  shared: Shared;
  testID?: string;
}) {
  const open = signal(!props.thread.resolved);
  const replying = signal(false);
  const text = signal("");
  const busy = signal<"reply" | "resolve" | "answer" | null>(null);
  let shownResolved = props.thread.resolved;
  const writtenOn = signal<ReferenceCommentThread | null>(null);
  const settling = () => writtenOn() === props.thread;
  const actions = () => props.shared.threadActions;

  const isOpen = () => {
    if (shownResolved !== props.thread.resolved) {
      shownResolved = props.thread.resolved;
      open.set(!props.thread.resolved);
    }
    return open();
  };

  const count = () => props.thread.replies.length;
  const summary = () =>
    count() === 0
      ? t("references.picker.thread.resolved")
      : count() === 1 ? t("references.picker.thread.resolvedOneReply") : t("references.picker.thread.resolvedReplies", { count: count() });

  const sendReply = async () => {
    const reply = actions()?.reply;
    const body = text().trim() ? text() : null;
    if (!reply || !body || busy()) return;
    busy.set("reply");
    try {
      if (await reply(props.thread.id, body)) {
        text.set("");
        replying.set(false);
      }
    } finally {
      busy.set(null);
    }
  };
  const toggleResolved = async () => {
    const settle = actions()?.setResolved;
    const { thread } = props;
    if (!settle || busy() || settling()) return;
    busy.set("resolve");
    try {
      if (await settle(thread.id, !thread.resolved)) writtenOn.set(thread);
    } finally {
      busy.set(null);
    }
  };
  const toggleAnswer = async () => {
    const answer = props.comment.answer;
    const setAnswer = actions()?.setAnswer;
    const { thread } = props;
    if (!setAnswer || !answer || busy() || settling()) return;
    busy.set("answer");
    try {
      if (await setAnswer(thread.id, !answer.chosen)) writtenOn.set(thread);
    } finally {
      busy.set(null);
    }
  };

  return () => {
    if (!isOpen()) {
      if (props.editing()) return props.body();
      return (
        <View tooltip={rowTooltip(t("contextTooltips.tracker.showThread"))} class="min-h-[26px] flex-row items-start">
          <View
            testID={part(props.testID, "show")}
            role="button"
            accessibilityState={{ expanded: false }}
            onPress={() => open.set(true)}
            class={cx("mt-1 flex-row items-center gap-1 hover:text-foreground", META, REFERENCE_META_TEXT)}
          >
            <Icon name="check" class="size-3.5 text-status-success" />
            <Text>{summary()}</Text>
            {props.thread.outdated ? (
              <View class={OUTDATED_CLASS}><Text>{t("review.card.outdated")}</Text></View>
            ) : null}
            <Icon name="arrow-right-s" class="size-3.5 opacity-70" />
          </View>
        </View>
      );
    }
    const answer = props.comment.answer;
    const setAnswer = actions()?.setAnswer;
    const spinning = busy() === "resolve" || settling();
    const answerSpinning = busy() === "answer" || settling();
    return (
      <>
        {props.body()}
        {count() > 0 ? (
          <View testID={part(props.testID, "replies")} class="mt-2 gap-3 border-s border-edge ps-3">
            {props.thread.replies.map((reply, index) => (
              <ReplyEntry testID={part(props.testID, `reply-${index}`)} reply={reply} shared={props.shared} />
            ))}
          </View>
        ) : null}
        {replying() ? (
          <View testID={part(props.testID, "reply-editor")} class="mt-2 gap-2">
            <ReferenceMarkdownEditor
              value={text()}
              onChange={(next: string) => text.set(next)}
              onSubmit={() => void sendReply()}
              onCancel={() => replying.set(false)}
              placeholder={t("references.picker.thread.replyPlaceholder")}
              disabled={busy() !== null}
              autoFocus
              aria-label={t("references.picker.thread.replyPlaceholder")}
            />
            <View class="flex-row items-center justify-end gap-2">
              <Button
                testID={part(props.testID, "reply-cancel")}
                size="sm"
                variant="ghost"
                onPress={() => replying.set(false)}
                disabled={busy() !== null}
                label={t("references.picker.thread.cancel")}
              />
              <Button
                testID={part(props.testID, "reply-send")}
                size="sm"
                onPress={() => void sendReply()}
                disabled={busy() !== null || !text().trim()}
              >
                {busy() === "reply" ? <Spin /> : null}
                <Text>{t("references.picker.thread.reply")}</Text>
              </Button>
            </View>
          </View>
        ) : null}
        <View testID={part(props.testID, "actions")} class="mt-1 -ms-1.5 flex-row flex-wrap items-center gap-1">
          {props.thread.outdated ? (
            <View class={OUTDATED_CLASS}><Text>{t("review.card.outdated")}</Text></View>
          ) : null}
          {actions()?.reply && props.thread.canReply && !replying() ? (
            <ThreadAction
              testID={part(props.testID, "reply")}
              label={t("references.picker.thread.reply")}
              tooltip={t("contextTooltips.tracker.replyToThread")}
              icon={<Icon name="chat-1" class="size-3.5" />}
              onPress={() => replying.set(true)}
              disabled={busy() !== null}
            />
          ) : null}
          {actions()?.setResolved && props.thread.canResolve ? (
            <ThreadAction
              testID={part(props.testID, "resolve")}
              label={t(props.thread.resolved ? "references.picker.thread.unresolve" : "references.picker.thread.resolve")}
              tooltip={t(props.thread.resolved ? "contextTooltips.tracker.reopenThread" : "contextTooltips.tracker.resolveThread")}
              icon={spinning ? <Spin /> : <Icon name={props.thread.resolved ? "arrow-go-back" : "check"} class="size-3.5" />}
              onPress={() => void toggleResolved()}
              disabled={busy() !== null || settling()}
            />
          ) : null}
          {setAnswer && answer?.canChange ? (
            <ThreadAction
              testID={part(props.testID, "answer")}
              label={t(answer.chosen ? "references.picker.discussion.unmarkAnswer" : "references.picker.discussion.markAnswer")}
              tooltip={t(answer.chosen ? "contextTooltips.tracker.unmarkAnswer" : "contextTooltips.tracker.markAnswer")}
              icon={answerSpinning ? <Spin /> : <Icon name={answer.chosen ? "arrow-go-back" : "checkbox-circle"} class="size-3.5" />}
              onPress={() => void toggleAnswer()}
              disabled={busy() !== null || settling()}
            />
          ) : null}
          {props.thread.resolved ? (
            <ThreadAction
              testID={part(props.testID, "collapse")}
              label={t("references.picker.thread.collapse")}
              tooltip={t("contextTooltips.tracker.hideThread")}
              icon={<Icon name="arrow-up-s" class="size-3.5" />}
              onPress={() => open.set(false)}
            />
          ) : null}
        </View>
      </>
    );
  };
}

function CommentEntry(props: { comment: ReferenceCommentItem; shared: Shared; testID?: string }) {
  const reveal = "group-hover:opacity-100";
  const { menu, editor } = useCommentMenu(props.comment, props.shared.commentActions, reveal, props.testID);
  const relative = () => relativeLabel(props.comment.createdAt, props.shared.now);
  const body = () => editor() ?? <CommentBody testID={part(props.testID, "body")} comment={props.comment} shared={props.shared} />;
  return (
    <>
      <Avatar
        testID={part(props.testID, "avatar")}
        author={props.comment.author}
        avatarUrl={props.comment.avatarUrl}
        class="absolute start-0 top-0 size-6"
      />
      <View testID={part(props.testID, "meta")} class={cx("min-w-0 flex-row flex-wrap items-center gap-x-1.5", META, REFERENCE_META_TEXT)}>
        <Text class="font-medium text-muted-foreground">{props.comment.author ?? "—"}</Text>
        {relative() ? <Text>{relative()}</Text> : null}
        {props.comment.context ? <Text class={cx("min-w-0 truncate font-mono", MICRO)}>{props.comment.context}</Text> : null}
        {props.comment.answer?.chosen ? (
          <View class={cx("flex-row items-center gap-0.5 rounded-full bg-status-success-background px-1.5 font-medium text-status-success-text", MICRO)}>
            <Icon name="checkbox-circle" class="size-3" />
            <Text>{t("references.picker.discussion.answerBadge")}</Text>
          </View>
        ) : null}
        <CommentRowActions
          testID={props.testID}
          comment={props.comment}
          onAttachComment={props.shared.onAttachComment}
          menu={menu}
          revealClass={reveal}
        />
      </View>
      {() => {
        const thread = props.comment.thread;
        return thread ? (
          <ThreadRest
            testID={part(props.testID, "thread")}
            comment={props.comment}
            thread={thread}
            body={body}
            editing={() => editor() !== null}
            shared={props.shared}
          />
        ) : body();
      }}
    </>
  );
}

function ReferenceEntry(props: { entry: ReferenceReferenceItem; shared: Shared; testID?: string }) {
  const reference = () => props.entry.reference;
  const label = () => {
    const { repository, issuePrefix, changeRequestPrefix } = props.shared.links;
    const ownRepo = repository ? joinProjectPath(repository.owner, repository.repo) : null;
    const current = reference();
    const mark = current.kind === "pull" ? changeRequestPrefix : issuePrefix;
    return current.repo && current.repo !== ownRepo ? `${current.repo}${mark}${current.number}` : `${mark}${current.number}`;
  };
  const relative = () => relativeLabel(reference().createdAt, props.shared.now);
  return (
    <>
      <Avatar
        testID={part(props.testID, "avatar")}
        author={reference().author?.login ?? null}
        avatarUrl={reference().author?.avatarUrl ?? null}
        class="absolute start-0 top-0 size-6"
      />
      <View testID={part(props.testID, "meta")} class={cx("min-h-6 min-w-0 flex-row flex-wrap content-center items-center gap-x-1.5", META, REFERENCE_META_TEXT)}>
        <Text class="font-medium text-muted-foreground">{reference().author?.login ?? "—"}</Text>
        {relative() ? <Text>{relative()}</Text> : null}
        <Text>{t("sourceBoard.references.mentionedIn")}</Text>
        <View tooltip={reference().title ? rowTooltip(reference().title) : undefined} class="min-w-0 max-w-full flex-row">
          <View
            testID={part(props.testID, "chip")}
            role="link"
            accessibilityLabel={t("sourceBoard.references.open", { reference: label() })}
            onPress={() => props.shared.openLink(reference().url)}
            class={cx(
              "h-5 min-w-0 max-w-full flex-row items-center rounded-full border border-edge px-1.5 font-mono text-muted-foreground transition-colors hover:bg-interactive-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              META,
            )}
          >
            <Text class="truncate">{label()}</Text>
          </View>
        </View>
      </View>
    </>
  );
}

function CommitAuthorAvatar(props: { name: string; avatarUrl: string }) {
  const broken = signal(false);
  return () =>
    broken() ? (
      <View class="size-3.5 shrink-0 items-center justify-center rounded-full bg-surface-muted">
        <Text class="leading-none">{props.name.slice(0, 1).toUpperCase()}</Text>
      </View>
    ) : (
      <Image src={props.avatarUrl} accessibilityElementsHidden class="size-3.5 shrink-0 rounded-full" onError={() => broken.set(true)} />
    );
}

function CommitGroup(props: { group: ReferenceCommitGroup; shared: Shared; testID?: string }) {
  const count = () => props.group.commits.length;
  return (
    <>
      <View testID={part(props.testID, "avatar")} class="absolute start-0 top-0 size-6 items-center justify-center rounded-full border border-edge bg-surface-elevated text-muted-foreground">
        <Icon name="git-commit" class="size-3.5" />
      </View>
      <View testID={part(props.testID, "meta")} class={cx("h-6 flex-row items-center", META, REFERENCE_META_TEXT)}>
        <Text>{count() === 1 ? t("references.picker.preview.commitsSingle") : t("references.picker.preview.commitsPlural", { count: count() })}</Text>
      </View>
      <View class="mt-0.5 gap-0.5">
        {props.group.commits.map((commit, index) => {
          const when = relativeLabel(commit.committedAt, props.shared.now);
          const sha = commit.sha.slice(0, 7);
          const url = commit.url;
          return (
            <View testID={part(props.testID, `commit-${index}`)} class={cx("min-w-0 flex-row items-baseline gap-2", META)}>
              {url ? (
                <View
                  testID={part(props.testID, `commit-${index}-sha`)}
                  role="link"
                  onPress={() => props.shared.openLink(url)}
                  class={cx("shrink-0 font-mono hover:text-foreground", MICRO, REFERENCE_META_TEXT)}
                >
                  <Text>{sha}</Text>
                </View>
              ) : (
                <Text class={cx("shrink-0 font-mono", MICRO, REFERENCE_META_TEXT)}>{sha}</Text>
              )}
              <View tooltip={commit.headline} class="min-w-0 flex-1">
                <Text class="truncate text-start text-foreground">{commit.headline}</Text>
              </View>
              {commit.author ? (
                <View class={cx("min-w-0 max-w-[40%] shrink-0 flex-row items-center gap-1 self-center", MICRO, REFERENCE_META_TEXT)}>
                  {commit.avatarUrl ? <CommitAuthorAvatar name={commit.author} avatarUrl={commit.avatarUrl} /> : null}
                  <Text class="truncate">{commit.author}</Text>
                </View>
              ) : null}
              {when ? <Text class={cx("shrink-0", MICRO, REFERENCE_META_TEXT)}>{when}</Text> : null}
            </View>
          );
        })}
      </View>
    </>
  );
}

export function ReferenceComments(props: ReferenceCommentsProps) {
  const shared = (): Shared => ({
    now: props.now,
    links: props.links ?? NO_LINKS,
    rewriteMarkdown: props.rewriteMarkdown,
    emojiShortcodesOf: props.emojiShortcodesOf,
    openLink: props.openLink ?? ((url) => void openUrl(url)),
    onAttachComment: props.onAttachComment,
    threadActions: props.threadActions,
    commentActions: props.commentActions,
  });
  return (
    <View testID={props.testID}>
      {() =>
        props.entries.map((entry, index) => {
          const isLast = index === props.entries.length - 1;
          const id = part(props.testID, entry.key);
          return (
            <View testID={id} class={cx("group relative ps-9", isLast ? "pb-0" : "pb-4")}>
              {!isLast ? <View class="absolute bottom-1 start-3 top-8 w-px bg-edge" /> : null}
              {entry.kind === "commits" ? (
                <CommitGroup testID={id} group={entry} shared={shared()} />
              ) : entry.kind === "reference" ? (
                <ReferenceEntry testID={id} entry={entry} shared={shared()} />
              ) : (
                <CommentEntry testID={id} comment={entry} shared={shared()} />
              )}
            </View>
          );
        })
      }
    </View>
  );
}
