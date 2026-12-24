import { batch, cleanup, computed, effect, Overlay, safeAreaInsets, signal, Text, untracked, View, windowSize } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";

import { GUEST_ITEM_MESSAGE_TEXT_MAX, type GuestActionItem } from "@openchamber/sdk";
import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import type { MobileCommentDraftController, MobileCommentScope } from "@/components/chat/composer/comment/mobileCommentDraft";
import { appendWithLineBreaks } from "@/components/chat/composer/text";
import {
  DESKTOP_MENU_FALLBACK_HEIGHT_PX,
  DESKTOP_MENU_FALLBACK_WIDTH_PX,
  getDesktopClampedX,
  getDesktopMenuY,
  type DesktopMenuPlacement,
} from "@/components/chat/message/selectionMenuPosition";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import type { GuestActionEntry } from "@/lib/guests/actions";
import type { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { FOCUS_FILL } from "./focus";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { SelectionHighlight } from "./selection-highlight";
import { SelectionReplyButtons, useSelectionReplies } from "./selection-reply-buttons";
import { SelectionCommentInput } from "./selection-comment-input";
import { Button } from "nsh/base";

import { toast } from "./toast";

export type TextSelectionRect = { left: number; top: number; width: number; height: number };

export type TextSelectionReport = {
  text: string;
  markdownText?: string;
  rect?: TextSelectionRect;
  messageId?: string | null;
  anchor?: ChatQuoteAnchor | null;
  dragging?: boolean;
  frame?: boolean;
  dismiss?: boolean;
  clear?: () => void;
};

export type TextSelectionEvent =
  | ({ type: "selection" } & TextSelectionReport)
  | { type: "moved" }
  | { type: "typed"; text: string };

export type NativeTextSelection = {
  observe: (
    container: ViewRef,
    options: { answerSelection: boolean; frameSelections: boolean },
    listener: (event: TextSelectionEvent) => void,
  ) => () => void;
  measure: (container: ViewRef) => TextSelectionRect | null;
  hasSelection: (container: ViewRef) => boolean;
  clear: (container: ViewRef) => void;
  hold?: () => void;
  release?: () => void;
  lineRects?: (container: ViewRef) => readonly TextSelectionRect[] | null;
  captureAnchor?: (container: ViewRef) => ChatQuoteAnchor | null;
  boundary?: (container: ViewRef) => { top: number; bottom: number } | null;
};

export type MessageTTS = {
  isPlaying: boolean;
  play: (text: string, options?: { summarize?: boolean }) => Promise<void> | void;
  stop: () => void;
};

export type SelectionCommentDictation = {
  dictationKey: string;
  startDictationScope: () => void;
  closeDictation: () => void;
  adoptDictation: (key: string) => void;
};

export type SelectionCommentHandoffDraft = {
  plainText: string;
  markdownText: string;
  messageId: string | null;
  anchor: ChatQuoteAnchor;
  commentText: string;
  pastedImages: ReadonlyMap<string, File>;
  dictationKey: string;
};

export type SelectionCommentHandoff = (options: {
  handoffKey: string;
  messageId: string;
  readDraft: () => SelectionCommentHandoffDraft | null;
  restore: (draft: SelectionCommentHandoffDraft, rect: TextSelectionRect) => void;
}) => () => void;

export type ProjectRef = { id: string; path: string };

export type SelectionNoteInput = { body: string; source: "selection"; origin?: { sessionId: string } };

export type TextSelectionMenuProps = {
  containerRef: Accessor<ViewRef | null>;
  readingKey: string;
  canReadAloud: boolean;
  answerSelection?: boolean;
  frameSelections?: boolean;
  textSelection?: NativeTextSelection;
  currentSessionId?: string | null;
  columnPinned?: boolean;
  focusColumnInput?: () => void;
  setPendingInputText?: (text: string, mode: "append", sessionId: string | null) => void;
  requestBtwComposer?: (request: { parentSessionId: string; text: string }) => void;
  addDraft?: ReturnType<typeof useInlineCommentDraftStore.getState>["addDraft"];
  mobileCommentController?: Pick<MobileCommentDraftController, "getScope" | "open"> | null;
  mobileCommentActive?: boolean;
  messageTTS?: MessageTTS;
  selectionActions?: readonly GuestActionEntry[];
  runSelectionAction?: (entry: GuestActionEntry, item: GuestActionItem) => void;
  isVSCodeRuntime?: boolean;
  selectionDirectory?: string;
  currentProjectRef?: ProjectRef | null;
  summarizeSelectionForNotes?: (text: string, sessionId: string | null) => Promise<string>;
  createNote?: (project: ProjectRef, note: SelectionNoteInput) => Promise<boolean>;
  commentImagePaste?: CommentImagePaste;
  commentDictation?: SelectionCommentDictation;
  selectionCommentHandoff?: SelectionCommentHandoff;
  registerActiveSelectionToolbar?: (toolbar: { addToChat: () => void; dismiss: () => void }) => () => void;
  wrapMarkdownSelectionForChat?: (markdown: string) => string;
  createChatDraftIdentity?: (runtimeKey: string, directory: string | null | undefined, sessionId: string | null) => ChatDraftIdentity | null;
  testID?: string;
};

type MenuPosition = { x: number; y: number; placement: DesktopMenuPlacement; show: boolean };

type PendingSelection = {
  plainText: string;
  markdownText: string;
  rect: TextSelectionRect;
  messageId: string | null;
  frame: boolean;
  anchor?: ChatQuoteAnchor | null;
  clear?: () => void;
};

const GLASS = `bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`;
const DESKTOP_BUTTON = `rounded-full px-3.5 py-1.5 text-sm font-medium leading-5 text-foreground transition-colors duration-150 hover:bg-interactive-hover ${FOCUS_FILL}`;
const MOBILE_BUTTON = "flex-row items-center gap-2 rounded-xl bg-foreground/[0.04] px-3 py-2.5 text-start text-sm font-medium leading-[17.5px] text-foreground transition-opacity duration-150 active:opacity-80";
const DIVIDER = "mx-0.5 h-5 w-px shrink-0 bg-interactive-border";

const noImagePaste = (): CommentImagePaste => ({
  takePastedImages: () => null,
  attachCitedImages: () => Promise.resolve(),
  discardPastedImages: () => undefined,
  snapshotPastedImages: () => new Map(),
  adoptPastedImages: () => undefined,
  pendingFilenames: new Set(),
});

const normalizeDistilledInsight = (insight: string): string => insight.trim().replace(/^[-*+]\s+/, "");

const trimSelectionValue = (value: string): string => value.trim();

export function TextSelectionMenu(props: TextSelectionMenuProps) {
  const position = signal<MenuPosition>({ x: 0, y: 0, placement: "above", show: false });
  const anchorVisible = signal(true);
  const selectedText = signal("");
  const selectedTextMarkdown = signal("");
  const selectedMessageId = signal<string | null>(null);
  const selectedAnchor = signal<ChatQuoteAnchor | null>(null);
  const commentMode = signal(false);
  const commentText = signal("");
  const commentRects = signal<readonly TextSelectionRect[] | null>(null);
  const isOpening = signal(false);
  const notesBusy = signal(false);
  const notesSelection = signal<PendingSelection | null>(null);
  const pendingVersion = signal(0);
  const fallbackImagePaste = noImagePaste();
  const imagePaste = () => props.commentImagePaste ?? fallbackImagePaste;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  let pending: PendingSelection | null = null;
  let menuWidth = DESKTOP_MENU_FALLBACK_WIDTH_PX;
  let menuHeight = DESKTOP_MENU_FALLBACK_HEIGHT_PX;
  let anchorRect: TextSelectionRect | null = null;
  let openFrame: number | null = null;
  let isMenuVisible = false;
  // A press on the pill takes focus from the answer's text view, which drops its selection and reports an
  // empty one; hiding the menu there unmounts the very button the press went down on, so its release never
  // becomes a press. The pill's buttons hold the menu for as long as their press lasts.
  let pressHeld = false;
  let activeAddToChatCleanup: (() => void) | null = null;

  const isMobile = () => useUIStore((state) => state.isMobile);
  const newSessionDraftOpen = computed(() => useSessionUIStore((state) => state.newSessionDraft?.open));
  const sessionId = computed(() => props.currentSessionId ?? null);
  const isReading = () => props.messageTTS?.isPlaying === true;
  const isCommentProtected = () => commentMode() && commentText().trim().length > 0;
  const container = () => props.containerRef();

  const setPending = (next: PendingSelection | null) => {
    pending = next;
    pendingVersion.update((value) => value + 1);
  };

  const releaseToolbar = () => {
    activeAddToChatCleanup?.();
    activeAddToChatCleanup = null;
  };

  const updateCommentRects = () => {
    const node = untracked(container);
    if (!pending || pending.frame || !node) {
      commentRects.set(pending?.rect ? [pending.rect] : null);
      return;
    }
    commentRects.set(props.textSelection?.lineRects?.(node) ?? [anchorRect ?? pending.rect]);
  };

  const clearNativeSelection = () => {
    const node = untracked(container);
    if (node) props.textSelection?.clear(node);
  };

  const hideMenu = () => {
    props.commentDictation?.closeDictation();
    const ended = pending;
    setPending(null);
    props.textSelection?.release?.();
    anchorRect = null;
    releaseToolbar();
    commentRects.set(null);
    ended?.clear?.();
    if (!isMenuVisible) return;
    if (openFrame !== null) {
      cancelAnimationFrame(openFrame);
      openFrame = null;
    }
    batch(() => {
      isOpening.set(false);
      position.update((previous) => ({ ...previous, show: false }));
      anchorVisible.set(true);
      selectedText.set("");
      selectedTextMarkdown.set("");
      selectedMessageId.set(null);
      selectedAnchor.set(null);
      commentMode.set(false);
      commentText.set("");
    });
    isMenuVisible = false;
  };

  cleanup(() => {
    releaseToolbar();
    if (openFrame !== null) cancelAnimationFrame(openFrame);
    openFrame = null;
  });

  effect(() => {
    sessionId();
    newSessionDraftOpen();
    return () => untracked(hideMenu);
  });

  effect(() => {
    const active = props.mobileCommentActive === true;
    if (!active && isMobile() && untracked(commentMode)) untracked(hideMenu);
  });

  const boundaryOf = () => {
    const node = untracked(container);
    return node ? props.textSelection?.boundary?.(node) ?? null : null;
  };

  const getDesktopPosition = (rect: TextSelectionRect) => {
    const viewport = untracked(windowSize);
    const boundary = boundaryOf();
    const { y, placement } = getDesktopMenuY({
      selectionTop: rect.top,
      selectionBottom: rect.top + rect.height,
      menuHeight,
      viewportHeight: viewport.height,
      boundaryTop: boundary ? boundary.top : 0,
    });
    const centerX = getDesktopClampedX(rect.left + rect.width / 2, viewport.width, menuWidth);
    return { x: Math.round(centerX - menuWidth / 2), y: Math.round(y), placement };
  };

  const moveTo = (rect: TextSelectionRect) => {
    const next = getDesktopPosition(rect);
    const previous = untracked(position);
    if (previous.x === next.x && previous.y === next.y && previous.placement === next.placement) return;
    position.set({ ...previous, ...next });
  };

  const wrapMarkdown = (markdown: string) => props.wrapMarkdownSelectionForChat?.(markdown) ?? markdown;

  const addMarkdownToChat = (markdownText: string) => {
    props.setPendingInputText?.(wrapMarkdown(markdownText), "append", props.columnPinned ? sessionId() : null);
    hideMenu();
    clearNativeSelection();
    queueMicrotask(() => props.focusColumnInput?.());
  };

  const showMenu = () => {
    const current = pending;
    if (!current) return;
    const shouldAnimateIn = !untracked(position).show;
    releaseToolbar();
    activeAddToChatCleanup = props.registerActiveSelectionToolbar?.({
      addToChat: () => addMarkdownToChat(current.markdownText),
      dismiss: hideMenu,
    }) ?? null;
    anchorRect = current.rect;
    batch(() => {
      selectedText.set(current.plainText);
      selectedTextMarkdown.set(current.markdownText);
      selectedMessageId.set(current.messageId);
      position.set(untracked(isMobile)
        ? { x: 0, y: 0, placement: "above", show: true }
        : { ...getDesktopPosition(current.rect), show: true });
    });
    isMenuVisible = true;
    if (shouldAnimateIn) {
      isOpening.set(true);
      if (openFrame !== null) cancelAnimationFrame(openFrame);
      openFrame = requestAnimationFrame(() => {
        isOpening.set(false);
        openFrame = null;
      });
    }
  };

  const followAnchor = () => {
    const node = untracked(container);
    const current = pending;
    if (!node || !current) return;
    const rect = props.textSelection?.measure(node) ?? null;
    if (!rect) return;
    anchorRect = rect;
    if (untracked(commentMode)) updateCommentRects();
    if (untracked(isMobile)) return;
    const boundary = boundaryOf();
    anchorVisible.set(!boundary || (rect.top + rect.height > boundary.top && rect.top < boundary.bottom));
    moveTo(rect);
  };

  const shown = () => position().show;

  effect(() => {
    if (!shown() || isMobile()) return;
    windowSize();
    untracked(() => {
      if (anchorRect) moveTo(anchorRect);
    });
  });

  const onMenuLayout = (size: { width: number; height: number }) => {
    if (!size.width || !size.height || untracked(isMobile)) return;
    const width = Math.round(size.width);
    const height = Math.round(size.height);
    if (width === menuWidth && height === menuHeight) return;
    menuWidth = width;
    menuHeight = height;
    if (anchorRect) moveTo(anchorRect);
  };

  const captureCommentAnchor = (): ChatQuoteAnchor | null => {
    const current = pending;
    if (current?.frame) return current.anchor ?? null;
    const node = untracked(container);
    if (!node || !current) return null;
    return props.textSelection?.captureAnchor?.(node) ?? current.anchor ?? null;
  };

  const openComment = (initialText: string) => {
    if (!untracked(selectedTextMarkdown)) return;
    releaseToolbar();
    imagePaste().discardPastedImages();
    selectedAnchor.set(captureCommentAnchor());
    props.commentDictation?.startDictationScope();
    batch(() => {
      commentText.set(initialText);
      commentMode.set(true);
    });
    updateCommentRects();
    props.textSelection?.hold?.();
    clearNativeSelection();
  };

  const handleSelection = (report: TextSelectionReport) => {
    const node = untracked(container);
    if (report.frame) {
      if (!props.frameSelections) return;
      const text = trimSelectionValue(report.text);
      const isFrameSelection = pending?.frame === true;
      if (!text && report.dismiss) {
        if (isFrameSelection && !isCommentProtected()) hideMenu();
        return;
      }
      if (untracked(commentMode) || props.mobileCommentActive) return;
      if (!text) {
        if (isFrameSelection) hideMenu();
        return;
      }
      setPending({
        plainText: text,
        markdownText: text,
        rect: report.rect ?? { left: 0, top: 0, width: 0, height: 0 },
        messageId: props.readingKey,
        frame: true,
        anchor: report.anchor ?? null,
        clear: report.clear,
      });
      showMenu();
      return;
    }
    if (untracked(commentMode)) return;
    const dragging = report.dragging === true;
    if (dragging) {
      if (props.mobileCommentActive || isCommentProtected()) return;
      hideMenu();
      return;
    }
    const text = trimSelectionValue(report.text);
    if (!text && pending?.frame) return;
    if (!text || !node) {
      if (pressHeld) return;
      hideMenu();
      return;
    }
    const replaced = pending;
    setPending({
      plainText: text,
      markdownText: report.markdownText ?? text,
      rect: report.rect ?? props.textSelection?.measure(node) ?? { left: 0, top: 0, width: 0, height: 0 },
      messageId: report.messageId ?? null,
      frame: false,
      anchor: report.anchor ?? null,
    });
    replaced?.clear?.();
    showMenu();
  };

  effect(() => {
    const node = container();
    const source = props.textSelection;
    if (!node || !source) return;
    const answerSelection = props.answerSelection === true;
    const frameSelections = props.frameSelections === true;
    return untracked(() => source.observe(node, { answerSelection, frameSelections }, (event) => {
      if (event.type === "selection") handleSelection(event);
      else if (event.type === "moved") {
        if (untracked(position).show || untracked(commentMode)) followAnchor();
      } else if (event.type === "typed") {
        if (!untracked(position).show || !untracked(anchorVisible) || untracked(commentMode) || untracked(isMobile)) return;
        if (Array.from(event.text).length !== 1 || /\s/.test(event.text)) return;
        openComment(event.text);
      }
    }));
  });

  effect(() => {
    const register = props.selectionCommentHandoff;
    const session = sessionId();
    if (!register || !session || props.answerSelection || props.frameSelections || isMobile()) return;
    const messageId = props.readingKey;
    return untracked(() => register({
      handoffKey: `${session}:${messageId}`,
      messageId,
      readDraft: () => {
        const anchor = untracked(selectedAnchor);
        if (!untracked(commentMode) || !anchor) return null;
        return {
          plainText: untracked(selectedText),
          markdownText: untracked(selectedTextMarkdown),
          messageId: untracked(selectedMessageId),
          anchor,
          commentText: untracked(commentText),
          pastedImages: imagePaste().snapshotPastedImages(),
          dictationKey: props.commentDictation?.dictationKey ?? props.readingKey,
        };
      },
      restore: (draft, rect) => {
        setPending({ plainText: draft.plainText, markdownText: draft.markdownText, messageId: draft.messageId, rect, frame: false, anchor: draft.anchor });
        showMenu();
        imagePaste().adoptPastedImages(draft.pastedImages);
        releaseToolbar();
        selectedAnchor.set(draft.anchor);
        props.commentDictation?.adoptDictation(draft.dictationKey);
        batch(() => {
          commentText.set(draft.commentText);
          commentMode.set(true);
        });
        updateCommentRects();
      },
    }));
  });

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
    if (!pending || !markdown) return null;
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
    const started = pending;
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
      if (pending !== started) return;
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
    if (pressHeld || props.mobileCommentActive || isCommentProtected()) return;
    const node = untracked(container);
    const nativeSelected = node && props.textSelection ? props.textSelection.hasSelection(node) : false;
    if (untracked(commentMode) || pending?.frame || !nativeSelected) hideMenu();
  };

  const isAddingToNotes = () => {
    pendingVersion();
    return notesBusy() && notesSelection() === pending;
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
      addDraft={props.addDraft} focusInput={props.focusColumnInput}
    />
  );

  const highlightOverlay = () => (
    <SelectionHighlight testID={part("highlight")} rects={commentMode() ? commentRects() : null} />
  );

  const mobileMenu = () => {
    const insets = safeAreaInsets();
    return (
      <View
        testID={props.testID}
        class={cx(
          "pointer-events-auto absolute start-3 end-3 z-50 mx-auto max-w-[420px] rounded-2xl p-2",
          GLASS,
          "transition-[opacity,transform] duration-200 ease-out",
          isOpening() ? "translate-y-[4px] opacity-0" : "translate-y-0 opacity-100",
        )}
        style={{ bottom: 8 + insets().bottom }}
      >
        <View class="flex-col gap-2">
          <View class="flex-row gap-2">
            <Button
              testID={part("comment")}
              role="button"
              focusable
              accessibilityLabel={t("chat.textSelection.actions.comment")}
              accessibilityDescription={t("chat.textSelection.title.commentOnSelection")}
              onPress={handleOpenMobileComment}
              class={cx(MOBILE_BUTTON, "flex-auto")}
            >
              <Icon name="chat-1" class="size-5 shrink-0" />
              <Text class="min-w-0 shrink whitespace-normal">{t("chat.textSelection.actions.comment")}</Text>
            </Button>
            {props.canReadAloud ? (
              <Button
                testID={part("read")}
                role="button"
                focusable
                accessibilityLabel={readAloudLabel()}
                onPress={handleReadAloud}
                class={cx(MOBILE_BUTTON, "flex-[1_0_auto]")}
              >
                <Icon name="volume-up" class={cx("size-5 shrink-0", isReading() && "text-primary-text")} />
                <Text class="min-w-0 shrink whitespace-normal">
                  {isReading() ? t("chat.textSelection.actions.stopReading") : t("chat.textSelection.actions.read")}
                </Text>
              </Button>
            ) : null}
          </View>
          <View class="flex-row flex-wrap gap-2">
            {sessionId() ? (
              <Button
                testID={part("ask")}
                role="button"
                focusable
                accessibilityLabel={t("chat.textSelection.actions.askOpenChamber")}
                accessibilityDescription={t("chat.textSelection.title.askOpenChamber")}
                onPress={handleAskOpenChamber}
                class={cx(MOBILE_BUTTON, "min-w-0 flex-[1_1_40%]")}
              >
                <Icon name="chat-ai-3" class="size-5 shrink-0" />
                <Text class="min-w-0 shrink whitespace-normal">{t("chat.textSelection.actions.askOpenChamber")}</Text>
              </Button>
            ) : null}
            {props.isVSCodeRuntime ? null : (
              <Button
                testID={part("notes")}
                role="button"
                focusable
                disabled={isAddingToNotes()}
                accessibilityLabel={t("chat.textSelection.actions.addToNotes")}
                accessibilityDescription={t("chat.textSelection.title.saveInsightToNotes")}
                onPress={() => void handleAddToNotes()}
                class={cx(MOBILE_BUTTON, "min-w-0 flex-[1_1_40%] disabled:opacity-60")}
              >
                {isAddingToNotes()
                  ? <Icon name="loader-4" testID={part("notes-loading")} class="size-5 shrink-0 animate-spin" />
                  : <Icon name="booklet" class="size-5 shrink-0" />}
                <Text class="min-w-0 shrink whitespace-normal">{t("chat.textSelection.actions.addToNotes")}</Text>
              </Button>
            )}
            {actions().map((entry) => (
              <Button
                testID={part(`action-${actionKey(entry)}`)}
                role="button"
                focusable
                accessibilityLabel={entry.action.label}
                onPress={() => runSelectionAction(entry)}
                class={cx(MOBILE_BUTTON, "min-w-0 flex-[1_1_40%]")}
              >
                <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-5 shrink-0" />
                <Text class="min-w-0 shrink whitespace-normal">{entry.action.label}</Text>
              </Button>
            ))}
            {replyButtons(true)}
          </View>
        </View>
      </View>
    );
  };

  const desktopButton = (name: string, label: string, title: string, onPress: () => void, children?: JSX.Element) => (
    <Button
      testID={part(name)}
      role="button"
      focusable
      accessibilityLabel={label}
      accessibilityDescription={title === label ? undefined : title}
      onPress={onPress}
      onPressDown={() => { pressHeld = true; }}
      onPressUp={() => { pressHeld = false; }}
      tooltip={rowTooltip(<Text>{title}</Text>, { testID: part(`${name}-tooltip`) })}
      class={DESKTOP_BUTTON}
    >
      {children ?? <Text>{label}</Text>}
    </Button>
  );

  const desktopPill = () => (
    <View
      testID={part("pill")}
      class={cx(
        "relative flex-row items-center whitespace-nowrap rounded-full p-1",
        GLASS,
        "transition-[opacity,transform] duration-200 ease-out",
        isOpening() ? "translate-y-[4px] opacity-0" : "translate-y-0 opacity-100",
      )}
    >
      {desktopButton("comment", t("chat.textSelection.actions.comment"), t("chat.textSelection.title.commentOnSelection"), () => openComment(""))}
      {sessionId() ? (
        <>
          <View testID={part("divider-ask")} class={DIVIDER} />
          {desktopButton("ask", t("chat.textSelection.actions.askOpenChamber"), t("chat.textSelection.title.askOpenChamber"), handleAskOpenChamber)}
        </>
      ) : null}
      {props.isVSCodeRuntime ? null : (
        <>
          <View testID={part("divider-notes")} class={DIVIDER} />
          <Button
            testID={part("notes")}
            role="button"
            focusable
            disabled={isAddingToNotes()}
            accessibilityLabel={t("chat.textSelection.actions.addToNotes")}
            accessibilityDescription={t("chat.textSelection.title.saveInsightToNotes")}
            onPress={() => void handleAddToNotes()}
            tooltip={rowTooltip(<Text>{t("chat.textSelection.title.saveInsightToNotes")}</Text>, { testID: part("notes-tooltip") })}
            class={cx(DESKTOP_BUTTON, "flex-row items-center gap-1.5 disabled:opacity-60")}
          >
            {isAddingToNotes() ? <Icon name="loader-4" testID={part("notes-loading")} class="size-4 animate-spin" /> : null}
            <Text class="whitespace-nowrap">{t("chat.textSelection.actions.addToNotes")}</Text>
          </Button>
        </>
      )}
      {actions().length > 0 ? <View testID={part("divider-actions")} class={DIVIDER} /> : null}
      {actions().map((entry) => (
        <Button
          testID={part(`action-${actionKey(entry)}`)}
          role="button"
          focusable
          accessibilityLabel={entry.action.label}
          onPress={() => runSelectionAction(entry)}
          tooltip={rowTooltip(<Text>{entry.action.label}</Text>, { testID: part(`action-${actionKey(entry)}-tooltip`) })}
          class={cx(
            "flex-row items-center rounded-full text-sm font-medium leading-5 text-foreground transition-colors duration-150 hover:bg-interactive-hover",
            FOCUS_FILL,
            entry.action.display === "icon" ? "size-8 justify-center" : "gap-1.5 px-3.5 py-1.5",
          )}
        >
          {entry.action.display === "icon" || entry.action.display === "both"
            ? <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} class="size-4" />
            : null}
          {entry.action.display === "icon" ? null : <Text class="whitespace-nowrap">{entry.action.label}</Text>}
        </Button>
      ))}
      {shownReplies().length > 0 ? (
        <>
          <View testID={part("divider-approve")} class={DIVIDER} />
          {replyButtons(false)}
        </>
      ) : null}
      {props.canReadAloud ? (
        <>
          <View testID={part("divider-read")} class={DIVIDER} />
          <Button
            testID={part("read")}
            role="button"
            focusable
            accessibilityLabel={readAloudLabel()}
            onPress={handleReadAloud}
            tooltip={rowTooltip(<Text>{readAloudLabel()}</Text>, { testID: part("read-tooltip") })}
            class={cx(
              "size-8 items-center justify-center rounded-full transition-colors duration-150 hover:bg-interactive-hover",
              FOCUS_FILL,
              isReading() ? "text-primary-text" : "text-foreground",
            )}
          >
            <Icon name="volume-up" class={cx("size-4", isReading() && "text-primary-text")} />
          </Button>
        </>
      ) : null}
    </View>
  );

  const commentInput = () => (
    <SelectionCommentInput
      testID={part("input")}
      value={commentText()}
      onChange={commentText.set}
      fieldKey={props.commentDictation?.dictationKey ?? props.readingKey}
      onSubmit={handleAttachComment}
      onCancel={hideMenu}
      imagePaste={imagePaste()}
      opening={isOpening()}
    />
  );

  const desktopShown = computed(() => shown() && !isMobile());
  const mobileShown = computed(() => shown() && isMobile());

  return (
    <>
      <If when={mobileShown()}>
        <Overlay class="pointer-events-none absolute inset-0" onPressOutside={onPressOutside}>
          <If when={commentMode()}>{highlightOverlay()}</If>
          <If when={!commentMode()}>{mobileMenu()}</If>
        </Overlay>
      </If>
      <If when={desktopShown()}>
        <Overlay class="pointer-events-none absolute inset-0" onPressOutside={onPressOutside}>
          {highlightOverlay()}
          <View
            testID={props.testID}
            class="pointer-events-auto absolute z-50"
            onLayout={({ bounds: { size } }) => onMenuLayout(size)}
            style={{
              left: position().x,
              ...(position().placement === "above" ? { bottom: windowSize().height - position().y } : { top: position().y }),
              visibility: anchorVisible() ? "visible" : "hidden",
            }}
          >
            <If when={commentMode()}>{commentInput()}</If>
            <If when={!commentMode()}>{desktopPill()}</If>
          </View>
        </Overlay>
      </If>
    </>
  );
}
