import { batch, cleanup, computed, effect, signal, untracked, windowSize } from "nsh";

import {
  DESKTOP_MENU_FALLBACK_HEIGHT_PX,
  DESKTOP_MENU_FALLBACK_WIDTH_PX,
  getDesktopClampedX,
  getDesktopMenuY,
} from "@/components/chat/message/selectionMenuPosition";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import type { TextSelectionMenuProps } from "./text-selection-menu";
import {
  noImagePaste,
  trimSelectionValue,
  type MenuPosition,
  type PendingSelection,
  type TextSelectionRect,
  type TextSelectionReport,
} from "./text-selection-model";

export function createSelectionMenu(props: TextSelectionMenuProps) {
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
  const holdPress = (held: boolean) => {
    pressHeld = held;
  };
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
    pressHeld = false;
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

  return {
    sessionId, selectedTextMarkdown, wrapMarkdown, hideMenu, clearNativeSelection, isReading, selectedText, selectedMessageId,
    captureCommentAnchor, selectedAnchor, commentMode, updateCommentRects, commentText, imagePaste, notesSelection, notesBusy,
    isCommentProtected, container, pendingVersion, part, commentRects, isOpening, openComment, shown, isMobile, onMenuLayout, position,
    anchorVisible, holdPress,
    get pending() { return pending; },
    set pending(value: typeof pending) { pending = value; },
    get pressHeld() { return pressHeld; },
  };
}

export type SelectionMenu = ReturnType<typeof createSelectionMenu>;
