import { computed, effect, Image, openUrl, platform, signal, Text, untracked, View } from "nsh";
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

function useCommentMenu(props: { comment: ReferenceCommentItem; shared: Shared; testID?: string }, revealClass: string) {
  const { testID } = props;
  const actions = () => props.shared.commentActions;
  const confirmDialog = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part(testID, "confirm"));
  const editing = signal<{ key: string; text: string } | null>(null);
  const busy = signal<"save" | "delete" | null>(null);
  let writing = false;
  const draftKey = () => commentDraftKey(actions()?.draftScope ?? "", props.comment.id);
  const draft = () => {
    const current = editing();
    return current?.key === draftKey() ? current.text : null;
  };
  const setDraft = (text: string | null) => editing.set(text === null ? null : { key: draftKey(), text });
  const closeEditor = () => {
    forgetCommentDraft(draftKey());
    setDraft(null);
  };
  const conversation = () => actions() !== undefined && isConversationComment(props.comment);
  const canUpdate = computed(() => conversation() && props.comment.canUpdate !== false);
  const canDelete = computed(() => conversation() && props.comment.canDelete !== false);
  const hasMenu = computed(() => canUpdate() || canDelete());
  const isEditing = computed(() => draft() !== null);
  const changed = () => {
    const text = draft();
    return text !== null && text.trim().length > 0 && text !== props.comment.body;
  };

  const save = async () => {
    const text = draft();
    const write = actions();
    const { comment } = props;
    const key = draftKey();
    if (!write || !changed() || text === null || writing) return;
    writing = true;
    busy.set("save");
    try {
      await write.update(comment, text);
      forgetCommentDraft(key);
      if (editing()?.key === key) editing.set(null);
    } catch (error) {
      toast.error(t("sourceBoard.comment.saveFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      writing = false;
      busy.set(null);
    }
  };

  const remove = async () => {
    const write = actions();
    const { comment } = props;
    if (!write || !canDelete() || writing) return;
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
      await write.remove(comment);
    } catch (error) {
      toast.error(t("sourceBoard.comment.deleteFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      writing = false;
      busy.set(null);
    }
  };

  const menu = () => hasMenu() ? (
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
        {canUpdate() ? (
          <DropdownMenuItem testID={part(testID, "edit")} onSelect={() => setDraft(commentDraft(draftKey()) ?? props.comment.body)}>
            <Icon name="edit" class="me-1 size-3.5" />
            <Text>{t("sourceBoard.comment.edit")}</Text>
          </DropdownMenuItem>
        ) : null}
        {canDelete() ? (
          <DropdownMenuItem testID={part(testID, "delete")} onSelect={() => void remove()}>
            <Icon name="delete-bin" class="me-1 size-3.5" />
            <Text>{t("sourceBoard.comment.delete")}</Text>
          </DropdownMenuItem>
        ) : null}
      </DropdownMenu>
      {confirmDialog.dialog}
    </View>
  ) : null;

  const editor = () => (
    <View testID={part(testID, "editor")} class="mt-2 gap-2">
      <ReferenceMarkdownEditor
        value={draft() ?? ""}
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

  return { menu, hasMenu, editor, isEditing };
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
  const visible = computed(() => shown().trim().length > 0);
  const suggestion = computed(() => (props.comment.location ? { excerpt: props.comment.excerpt ?? null } : null));
  return () =>
    visible() ? (
      <MarkdownSuggestionContext.Provider value={suggestion()}>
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
  menu: () => JSX.Element;
  hasMenu: boolean;
  revealClass: string;
  testID?: string;
}) {
  const canAttach = computed(() => props.onAttachComment !== undefined);
  const shown = computed(() => canAttach() || props.hasMenu);
  return () => shown() ? (
    <View class="ms-auto flex-row items-center gap-1">
      {canAttach() ? (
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
  ) : null;
}

function ReplyEntry(props: { reply: ReferenceCommentItem; shared: Shared; testID?: string }) {
  const reveal = "group-hover/reply:opacity-100";
  const { menu, hasMenu, editor, isEditing } = useCommentMenu({
    get comment() { return props.reply; },
    shared: props.shared,
    testID: props.testID,
  }, reveal);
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
          hasMenu={hasMenu()}
          revealClass={reveal}
        />
      </View>
      {() => isEditing() ? editor() : <CommentBody testID={part(props.testID, "body")} comment={props.reply} shared={props.shared} />}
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
  const writtenOn = signal<ReferenceCommentThread | null>(null);
  const settling = () => writtenOn() === props.thread;
  const actions = () => props.shared.threadActions;

  const resolved = computed(() => props.thread.resolved);
  effect(() => open.set(!resolved()));
  const view = computed(() => (open() ? "open" : props.editing() ? "editing" : "folded"));
  const outdated = computed(() => props.thread.outdated === true);
  const hasReplies = computed(() => props.thread.replies.length > 0);
  const canReply = computed(() => actions()?.reply !== undefined && props.thread.canReply && !replying());
  const canResolve = computed(() => actions()?.setResolved !== undefined && props.thread.canResolve);
  const canAnswer = computed(() => actions()?.setAnswer !== undefined && props.comment.answer?.canChange === true);
  const chosen = computed(() => props.comment.answer?.chosen === true);
  const spinning = computed(() => busy() === "resolve" || settling());
  const answerSpinning = computed(() => busy() === "answer" || settling());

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
    if (view() === "editing") return props.body();
    if (view() === "folded") {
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
            {outdated() ? (
              <View class={OUTDATED_CLASS}><Text>{t("review.card.outdated")}</Text></View>
            ) : null}
            <Icon name="arrow-right-s" class="size-3.5 opacity-70" />
          </View>
        </View>
      );
    }
    return (
      <>
        {props.body}
        {hasReplies() ? (
          <View testID={part(props.testID, "replies")} class="mt-2 gap-3 border-s border-edge ps-3">
            <Each of={props.thread.replies} key={(reply) => reply.key}>{(reply, index) => (
              <ReplyEntry testID={part(props.testID, `reply-${index()}`)} reply={reply()} shared={props.shared} />
            )}</Each>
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
          {outdated() ? (
            <View class={OUTDATED_CLASS}><Text>{t("review.card.outdated")}</Text></View>
          ) : null}
          {canReply() ? (
            <ThreadAction
              testID={part(props.testID, "reply")}
              label={t("references.picker.thread.reply")}
              tooltip={t("contextTooltips.tracker.replyToThread")}
              icon={<Icon name="chat-1" class="size-3.5" />}
              onPress={() => replying.set(true)}
              disabled={busy() !== null}
            />
          ) : null}
          {canResolve() ? (
            <ThreadAction
              testID={part(props.testID, "resolve")}
              label={t(resolved() ? "references.picker.thread.unresolve" : "references.picker.thread.resolve")}
              tooltip={t(resolved() ? "contextTooltips.tracker.reopenThread" : "contextTooltips.tracker.resolveThread")}
              icon={spinning() ? <Spin /> : <Icon name={resolved() ? "arrow-go-back" : "check"} class="size-3.5" />}
              onPress={() => void toggleResolved()}
              disabled={busy() !== null || settling()}
            />
          ) : null}
          {canAnswer() ? (
            <ThreadAction
              testID={part(props.testID, "answer")}
              label={t(chosen() ? "references.picker.discussion.unmarkAnswer" : "references.picker.discussion.markAnswer")}
              tooltip={t(chosen() ? "contextTooltips.tracker.unmarkAnswer" : "contextTooltips.tracker.markAnswer")}
              icon={answerSpinning() ? <Spin /> : <Icon name={chosen() ? "arrow-go-back" : "checkbox-circle"} class="size-3.5" />}
              onPress={() => void toggleAnswer()}
              disabled={busy() !== null || settling()}
            />
          ) : null}
          {resolved() ? (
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
  const { menu, hasMenu, editor, isEditing } = useCommentMenu(props, reveal);
  const relative = () => relativeLabel(props.comment.createdAt, props.shared.now);
  const threads = computed(() => (props.comment.thread ? [props.comment.thread] : []));
  const hasThread = computed(() => threads().length > 0);
  const body = () => isEditing() ? editor() : <CommentBody testID={part(props.testID, "body")} comment={props.comment} shared={props.shared} />;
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
          hasMenu={hasMenu()}
          revealClass={reveal}
        />
      </View>
      <Each of={threads()} key={() => "thread"}>{(thread) => (
        <ThreadRest
          testID={part(props.testID, "thread")}
          comment={props.comment}
          thread={thread()}
          body={body}
          editing={isEditing}
          shared={props.shared}
        />
      )}</Each>
      {() => hasThread() ? null : body()}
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

function Entry(props: { entry: ReferenceTimelineEntry; shared: Shared; testID?: string }) {
  const comments = computed(() => (props.entry.kind === "comment" ? [props.entry] : []));
  const commits = computed(() => (props.entry.kind === "commits" ? [props.entry] : []));
  const references = computed(() => (props.entry.kind === "reference" ? [props.entry] : []));
  return (
    <>
      <Each of={comments()} key={(entry) => entry.key}>{(entry) => <CommentEntry testID={props.testID} comment={entry()} shared={props.shared} />}</Each>
      <Each of={commits()} key={(entry) => entry.key}>{(entry) => <CommitGroup testID={props.testID} group={entry()} shared={props.shared} />}</Each>
      <Each of={references()} key={(entry) => entry.key}>{(entry) => <ReferenceEntry testID={props.testID} entry={entry()} shared={props.shared} />}</Each>
    </>
  );
}

export function ReferenceComments(props: ReferenceCommentsProps) {
  const shared: Shared = {
    get now() { return props.now; },
    get links() { return props.links ?? NO_LINKS; },
    get rewriteMarkdown() { return props.rewriteMarkdown; },
    get emojiShortcodesOf() { return props.emojiShortcodesOf; },
    get openLink() { return props.openLink ?? ((url: string) => void openUrl(url)); },
    get onAttachComment() { return props.onAttachComment; },
    get threadActions() { return props.threadActions; },
    get commentActions() { return props.commentActions; },
  };
  return (
    <View testID={props.testID}>
      <Each of={props.entries} key={(entry) => entry.key}>{(entry, index) => {
        const isLast = computed(() => index() === props.entries.length - 1);
        const id = part(props.testID, untracked(entry).key);
        return (
          <View testID={id} class={cx("group relative ps-9", isLast() ? "pb-0" : "pb-4")}>
            {!isLast() ? <View class="absolute bottom-1 start-3 top-8 w-px bg-edge" /> : null}
            <Entry testID={id} entry={entry()} shared={shared} />
          </View>
        );
      }}</Each>
    </View>
  );
}
