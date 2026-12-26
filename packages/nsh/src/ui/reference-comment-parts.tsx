import { computed, Image, signal, Text, View, type JSX } from "nsh";

import { commentDraft, commentDraftKey, forgetCommentDraft, rememberCommentDraft } from "@/components/references/referenceCommentDrafts";
import { REFERENCE_META_TEXT } from "@/components/references/referencePickerItems";
import type { ReferenceCommentItem } from "@/components/references/referenceTimeline";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { ReferenceMarkdownContext } from "./collapsed-body";
import { useConfirmDialog } from "./confirm-dialog";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MarkdownSuggestionContext } from "./markdown-fences";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { COMMENT_MENU_BUTTON_CLASS, isConversationComment, META, MICRO, NO_LINKS, part, relativeLabel, touch, type Shared } from "./reference-comments-model";
import { ReferenceMarkdownEditor } from "./reference-markdown-editor";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";

export function Spin(props: { class?: string }) {
  return <Icon name="loader-4" class={cx("size-3.5 animate-spin", props.class)} />;
}

export function useCommentMenu(props: { comment: ReferenceCommentItem; shared: Shared; testID?: string }, revealClass: string) {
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
            <Icon name="edit" class="me-1 size-3.5 text-muted-foreground" />
            <Text>{t("sourceBoard.comment.edit")}</Text>
          </DropdownMenuItem>
        ) : null}
        {canDelete() ? (
          <DropdownMenuItem testID={part(testID, "delete")} onSelect={() => void remove()}>
            <Icon name="delete-bin" class="me-1 size-3.5 text-muted-foreground" />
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

export function Avatar(props: { author: string | null; avatarUrl: string | null; class: string; testID?: string }) {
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

export function CommentBody(props: { comment: ReferenceCommentItem; shared: Shared; testID?: string }) {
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

export function CommentRowActions(props: {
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
            class={cx("max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1 transition-opacity hover:text-foreground focus-visible:opacity-100", touch ? "opacity-100" : "opacity-0", props.revealClass)}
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

export function ReplyEntry(props: { reply: ReferenceCommentItem; shared: Shared; testID?: string }) {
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
