import { GUEST_ITEM_MESSAGE_TEXT_MAX } from "@openchamber/sdk";
import { untracked } from "nsh";

import type { MobileCommentScope } from "@/components/chat/composer/comment/mobileCommentDraft";
import { appendWithLineBreaks } from "@/components/chat/composer/text";
import type { GuestActionEntry } from "@/lib/guests/actions";

import { t } from "../lib/i18n";
import { SelectionReplyButtons, useSelectionReplies } from "./selection-reply-buttons";
import type { TextSelectionMenuProps } from "./text-selection-menu";
import { normalizeDistilledInsight, type SelectionNoteInput } from "./text-selection-model";
import type { SelectionMenu } from "./text-selection-state";
import { toast } from "./toast";

export function createSelectionActions(menu: SelectionMenu, props: TextSelectionMenuProps) {
  const {
    sessionId, selectedTextMarkdown, wrapMarkdown, hideMenu, clearNativeSelection, isReading, selectedText, selectedMessageId,
    captureCommentAnchor, selectedAnchor, commentMode, updateCommentRects, commentText, imagePaste, notesSelection, notesBusy,
    isCommentProtected, container, pendingVersion, part,
  } = menu;

  const handleAskOpenChamber = () => {
    const session = sessionId();
    const markdown = untracked(selectedTextMarkdown);
    if (!session || !markdown) return;
    props.requestBtwComposer?.({ parentSessionId: session, text: appendWithLineBreaks("", wrapMarkdown(markdown)) });
    hideMenu();
    clearNativeSelection();
    queueMicrotask(() => props.focusColumnInput?.());
  };

  const handleReadAloud = () => {
    if (isReading()) {
      props.messageTTS?.stop();
      return;
    }
    const text = untracked(selectedText);
    if (!text) return;
    void props.messageTTS?.play(text, { summarize: false });
    hideMenu();
    clearNativeSelection();
  };

  const handleOpenMobileComment = () => {
    if (!untracked(selectedTextMarkdown)) return;
    const controller = props.mobileCommentController;
    if (!controller) {
      hideMenu();
      return;
    }
    const quote = {
      plainText: untracked(selectedText),
      markdownText: untracked(selectedTextMarkdown),
      messageId: untracked(selectedMessageId),
      anchor: captureCommentAnchor(),
    };
    selectedAnchor.set(quote.anchor);
    commentMode.set(true);
    updateCommentRects();
    clearNativeSelection();
    if (!controller.open(quote)) hideMenu();
  };

  const handleAttachComment = () => {
    const target = props.mobileCommentController?.getScope() ?? null;
    const markdown = untracked(selectedTextMarkdown);
    if (!markdown || !target) {
      hideMenu();
      return;
    }
    const text = untracked(commentText);
    const draftId = props.addDraft?.(
      { directory: target.directory, sessionKey: target.sessionKey },
      {
        source: "chat-quote",
        fileLabel: untracked(selectedMessageId) ?? "",
        startLine: 1,
        endLine: 1,
        code: markdown,
        language: "",
        text: text.trim(),
        anchor: untracked(selectedAnchor) ?? undefined,
      },
    );
    if (!draftId) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }
    const paste = imagePaste();
    hideMenu();
    queueMicrotask(() => {
      props.focusColumnInput?.();
      const identity = props.createChatDraftIdentity
        ? props.createChatDraftIdentity(target.runtimeKey, target.directory, target.sessionKey)
        : undefined;
      void paste.attachCitedImages(text, identity);
    });
  };

  const getApprovalSelection = () => {
    const markdown = untracked(selectedTextMarkdown);
    if (!menu.pending || !markdown) return null;
    return { markdownText: markdown, messageId: untracked(selectedMessageId), anchor: captureCommentAnchor() };
  };

  const finishApproval = () => {
    hideMenu();
    clearNativeSelection();
  };

  const handleAddToNotes = async () => {
    const project = props.currentProjectRef ?? null;
    const text = untracked(selectedText);
    if (!text || !project) {
      if (!project) toast.error(t("chat.textSelection.toast.noProject"));
      return;
    }
    const started = menu.pending;
    notesSelection.set(started);
    const session = sessionId();
    try {
      notesBusy.set(true);
      const noteText = props.summarizeSelectionForNotes
        ? await props.summarizeSelectionForNotes(untracked(selectedTextMarkdown) || text, session)
        : "";
      const insight = normalizeDistilledInsight(noteText);
      if (!insight || !props.createNote) {
        toast.error(t("chat.textSelection.toast.addToNotesFailed"));
        return;
      }
      const note: SelectionNoteInput = { body: insight, source: "selection" };
      if (session) note.origin = { sessionId: session };
      const saved = await props.createNote(project, note);
      if (!saved) {
        toast.error(t("chat.textSelection.toast.addToNotesFailed"));
        return;
      }
      toast.success(t("chat.textSelection.toast.addToNotesSuccess"));
      if (menu.pending !== started) return;
      hideMenu();
      clearNativeSelection();
    } catch (error) {
      const description = error instanceof Error ? error.message : undefined;
      toast.error(t("chat.textSelection.toast.addToNotesFailed"), description ? { description } : undefined);
    } finally {
      notesBusy.set(false);
    }
  };

  const runSelectionAction = (entry: GuestActionEntry) => {
    const session = sessionId();
    const messageId = untracked(selectedMessageId);
    if (!session || !messageId) return;
    props.runSelectionAction?.(entry, {
      kind: "selection",
      action: entry.action.id,
      sessionId: session,
      directory: props.selectionDirectory || null,
      messageId,
      text: untracked(selectedTextMarkdown).slice(0, GUEST_ITEM_MESSAGE_TEXT_MAX),
    });
    hideMenu();
  };

  const onPressOutside = () => {
    if (menu.pressHeld || props.mobileCommentActive || isCommentProtected()) return;
    const node = untracked(container);
    const nativeSelected = node && props.textSelection ? props.textSelection.hasSelection(node) : false;
    if (untracked(commentMode) || menu.pending?.frame || !nativeSelected) hideMenu();
  };

  const isAddingToNotes = () => {
    pendingVersion();
    return notesBusy() && notesSelection() === menu.pending;
  };
  const readAloudLabel = () => (isReading() ? t("chat.messageBody.tts.stopSpeaking") : t("chat.messageBody.tts.readAloud"));
  const actions = () => (sessionId() && selectedMessageId() ? props.selectionActions ?? [] : []);
  const actionKey = (entry: GuestActionEntry) => `${entry.guest.id}:${entry.action.id}`;
  const shownReplies = useSelectionReplies(() => Boolean(sessionId() && selectedMessageId()));

  const replyButtons = (mobile: boolean) => (
    <SelectionReplyButtons
      testID={part("approve")} replies={shownReplies()} mobile={mobile}
      getSelection={getApprovalSelection} onSuccess={finishApproval}
      getScope={(): MobileCommentScope | null => props.mobileCommentController?.getScope() ?? null}
      addDraft={props.addDraft} focusInput={props.focusColumnInput} holdPress={menu.holdPress}
    />
  );

  return {
    handleOpenMobileComment, readAloudLabel, handleReadAloud, handleAskOpenChamber, isAddingToNotes, handleAddToNotes, actions,
    actionKey, runSelectionAction, replyButtons, shownReplies, handleAttachComment, onPressOutside,
  };
}

export type SelectionActions = ReturnType<typeof createSelectionActions>;
