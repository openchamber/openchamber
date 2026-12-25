import { computed, effect, Overlay, signal, Text, untracked, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import type { ChatQuoteHighlightApi, ChatQuoteMark } from "@/components/chat/hooks/chatQuoteHighlightStore";
import type { MobileCommentDraftController } from "@/components/chat/composer/comment/mobileCommentDraft";
import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import { foldContextRows } from "@/components/chat/composer/ui/contextRowFold";
import { isWholeFileComment } from "@/components/comments/wholeFileComment";
import { readBrowserAnnotationPrompt, withoutBrowserAnnotationComment, withoutBrowserAnnotationScreenshot } from "@/lib/browser/annotationPrompt";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchorContract";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { chatQuoteExcerpt, quoteDisplayText } from "@/lib/messages/quoteDisplayText";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProvider } from "@/lib/source-control/types";
import type { InlineCommentDraft, InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { t } from "../lib/i18n";
import { ChatQuoteBody } from "./chat-quote-body";
import { ScrollableOverlay } from "./scrollable-overlay";
import { type RowView, firstLine } from "./composer-context-model";
import { DraftRow } from "./composer-context-draft-row";

export type ComposerContextAttachedFile = {
  id: string;
  filename: string;
};

export type ComposerContextCommentSource = {
  canOpen: (draft: InlineCommentDraft) => boolean;
  open: (draft: InlineCommentDraft) => void;
};

export type ComposerContextRowsProps = {
  draftTarget: InlineCommentDraftTarget | null;
  isMobile: boolean;
  onOpenAttachment: (filename: string) => void;
  surfaceActive: boolean;
  drafts?: readonly InlineCommentDraft[];
  updateDraft?: (
    target: InlineCommentDraftTarget,
    draftId: string,
    updates: Partial<Omit<InlineCommentDraft, "id" | "createdAt" | "sessionKey">>,
  ) => boolean;
  removeDraft?: (target: InlineCommentDraftTarget, draftId: string) => void;
  attachedFiles?: readonly ComposerContextAttachedFile[];
  removeAttachedFile?: (id: string) => void;
  quoteHighlights?: ChatQuoteHighlightApi | null;
  legacyQuoteAnchor?: (quote: string) => ChatQuoteAnchor;
  mobileComment?: MobileCommentDraftController | null;
  openCommentSource?: ComposerContextCommentSource;
  changeRequestTermOf?: (provider: SourceControlProvider) => ChangeRequestTerm;
  fileWithOrigin?: (file: string, origin: DiffCommentOrigin | undefined) => string;
  createImagePaste?: () => CommentImagePaste;
  testID?: string;
};

const VISIBLE_ROWS = 4;

const EMPTY_DRAFTS: readonly InlineCommentDraft[] = [];
const EMPTY_FILES: readonly ComposerContextAttachedFile[] = [];

const basename = (path: string): string => {
  const segments = path.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? path;
};

const location = (file: string, start: number, end: number): string => {
  if (start <= 0) return file;
  return start === end ? `${file}:${start}` : `${file}:${start}-${end}`;
};

const opensDiff = (origin: DiffCommentOrigin | undefined): boolean => Boolean(origin && origin.kind !== "working-tree");

const noImagePaste = (): CommentImagePaste => ({
  takePastedImages: () => null,
  attachCitedImages: () => Promise.resolve(),
  discardPastedImages: () => undefined,
  snapshotPastedImages: () => new Map(),
  adoptPastedImages: () => undefined,
  pendingFilenames: new Set(),
});

let publisherCount = 0;

export function ComposerContextRows(props: ComposerContextRowsProps) {
  const openId = signal<string | null>(null);
  const list = signal<ViewRef | null>(null);
  const showAll = signal(false);
  const quotePublisher = `composer-context-rows-${(publisherCount += 1)}`;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const drafts = () => (props.draftTarget ? props.drafts ?? EMPTY_DRAFTS : EMPTY_DRAFTS);
  const attachedFiles = () => props.attachedFiles ?? EMPTY_FILES;
  const attachmentFilenames = computed(() => attachedFiles().map((file) => file.filename));

  const termOf = (draft: InlineCommentDraft): ChangeRequestTerm =>
    draft.provider && props.changeRequestTermOf ? props.changeRequestTermOf(draft.provider) : "pullRequest";

  const quoteAnchorOf = (draft: InlineCommentDraft): ChatQuoteAnchor | undefined =>
    draft.anchor ?? props.legacyQuoteAnchor?.(draft.code);

  const viewOf = (draft: InlineCommentDraft): RowView => {
    switch (draft.source) {
      case "chat-quote": {
        const quote = quoteDisplayText(draft.code);
        const excerpt = chatQuoteExcerpt(draft.code, draft.anchor);
        return {
          icon: "chat-1",
          title: t("chat.message.context.chatQuote"),
          snippet: firstLine(quote),
          quote,
          quoteContent: <ChatQuoteBody excerpt={excerpt} />,
          mono: false,
          comment: draft.text,
          editable: true,
        };
      }
      case "terminal": {
        const title = t("chat.chatInput.terminalContext", { terminal: draft.fileLabel, start: draft.startLine, end: draft.endLine });
        return { icon: "terminal", title, snippet: title, quote: draft.code, mono: true, comment: "", editable: false };
      }
      case "preview-annotation": {
        const annotation = readBrowserAnnotationPrompt(draft.code);
        return {
          icon: "global",
          title: t("chat.message.context.browserAnnotation", { page: draft.fileLabel }),
          snippet: annotation.texts[0] ?? annotation.page ?? draft.fileLabel,
          quote: annotation.texts.join("\n") || annotation.page || "",
          mono: false,
          comment: draft.text || annotation.comment || "",
          editable: true,
        };
      }
      case "pr-comment": {
        const title = t(changeRequestCopy("chat.message.context.prComment", termOf(draft)), { label: draft.fileLabel });
        return { icon: "git-pull-request", title, snippet: firstLine(draft.code) || title, quote: draft.code, mono: true, comment: draft.text, editable: true };
      }
      case "pr-check": {
        const title = t(changeRequestCopy("chat.message.context.prCheck", termOf(draft)), { label: draft.fileLabel });
        return { icon: "close-circle", iconClass: "text-status-error", title, snippet: title, quote: draft.code, mono: true, comment: draft.text, editable: true };
      }
      case "file-quote": {
        const file = basename(draft.fileLabel);
        const title = draft.startLine > 0 && draft.endLine > 0
          ? (draft.startLine === draft.endLine
            ? t("chat.message.context.codeCommentLine", { file, line: draft.startLine })
            : t("chat.message.context.codeComment", { file, start: draft.startLine, end: draft.endLine }))
          : t("chat.message.context.fileQuote", { file });
        return { icon: "file-text", title, snippet: location(file, draft.startLine, draft.endLine), quote: draft.code, mono: false, comment: draft.text, editable: true };
      }
      default: {
        const name = basename(draft.fileLabel);
        const file = props.fileWithOrigin ? props.fileWithOrigin(name, draft.origin) : name;
        const wholeFile = isWholeFileComment(draft);
        const title = wholeFile
          ? t("chat.message.context.codeCommentFile", { file })
          : draft.startLine === draft.endLine
            ? t("chat.message.context.codeCommentLine", { file, line: draft.startLine })
            : t("chat.message.context.codeComment", { file, start: draft.startLine, end: draft.endLine });
        return {
          icon: "code-sslash",
          title,
          snippet: wholeFile ? file : location(file, draft.startLine, draft.endLine),
          quote: draft.code,
          mono: true,
          comment: draft.text,
          editable: true,
        };
      }
    }
  };

  const quoteMarks = computed<ChatQuoteMark[]>(() => {
    const target = props.draftTarget;
    if (!target) return [];
    return drafts().flatMap((draft) => {
      const anchor = draft.source === "chat-quote" && draft.fileLabel ? quoteAnchorOf(draft) : undefined;
      if (!anchor) return [];
      return [{
        id: draft.id,
        messageId: draft.fileLabel,
        anchor,
        comment: draft.text,
        updateComment: (text: string) => props.updateDraft?.(target, draft.id, { text }) ?? false,
        remove: () => props.removeDraft?.(target, draft.id),
      }];
    });
  });

  effect(() => {
    const api = props.quoteHighlights;
    if (!api) return;
    const marks = quoteMarks();
    untracked(() => api.publishMarks(quotePublisher, marks));
    return () => api.publishMarks(quotePublisher, []);
  });

  const composingDraftId = computed(() =>
    props.surfaceActive ? drafts().filter((draft) => draft.composing).at(-1)?.id ?? null : null,
  );
  const openDraftId = () => composingDraftId() ?? openId();

  const folded = computed(() =>
    foldContextRows(drafts(), { limit: VISIBLE_ROWS, showAll: showAll(), keepId: composingDraftId() }),
  );

  effect(() => {
    const composing = composingDraftId();
    const current = openId();
    const open = openDraftId();
    const visible = folded().visible;
    untracked(() => {
      if (composing && current && current !== composing) openId.set(null);
      if (open && !visible.some((draft) => draft.id === open)) openId.set(null);
    });
  });

  effect(() => {
    if (drafts().length <= VISIBLE_ROWS) untracked(() => showAll.set(false));
  });

  const imagePastes = new Map<string, CommentImagePaste>();
  const imagePasteFor = (draftId: string): CommentImagePaste => {
    const existing = imagePastes.get(draftId);
    if (existing) return existing;
    const created = props.createImagePaste ? props.createImagePaste() : noImagePaste();
    imagePastes.set(draftId, created);
    return created;
  };

  const saveComment = (target: InlineCommentDraftTarget, draft: InlineCommentDraft, text: string): boolean => {
    const legacyAnnotationComment = draft.source === "preview-annotation" && readBrowserAnnotationPrompt(draft.code).comment !== null;
    return props.updateDraft?.(target, draft.id, legacyAnnotationComment
      ? { text, code: withoutBrowserAnnotationComment(draft.code) }
      : { text }) ?? false;
  };

  const removeScreenshotFile = (draft: InlineCommentDraft) => {
    const screenshot = draft.screenshot ? attachedFiles().find((file) => file.filename === draft.screenshot) : undefined;
    if (screenshot) props.removeAttachedFile?.(screenshot.id);
  };

  const editsInPlace = () => !props.isMobile || !props.mobileComment;

  const watchesOutside = computed(() => {
    const open = drafts().find((draft) => draft.id === openId());
    return open !== undefined && !(editsInPlace() && viewOf(open).editable);
  });

  const toggle = (target: InlineCommentDraftTarget, draft: InlineCommentDraft, view: RowView) => {
    if (openDraftId() === draft.id) {
      openId.set(null);
      return;
    }
    const mobileComment = props.mobileComment;
    if (props.isMobile && mobileComment && view.editable) {
      if (draft.source === "preview-annotation" && !draft.text && readBrowserAnnotationPrompt(draft.code).comment !== null) {
        saveComment(target, draft, view.comment);
      }
      mobileComment.openEdit({
        target,
        draftId: draft.id,
        quote: { plainText: view.quote.trim() ? view.quote : view.title, markdownText: view.quote, messageId: null },
        text: view.comment,
      });
      return;
    }
    openId.set(draft.id);
  };

  const renderRow = (target: InlineCommentDraftTarget, draft: () => InlineCommentDraft) => {
    const view = () => viewOf(draft());
    const revealAnchor = () => {
      const current = draft();
      return props.quoteHighlights && current.source === "chat-quote" && current.fileLabel ? quoteAnchorOf(current) : undefined;
    };
    return (
      <DraftRow
        testID={id(`row-${draft().id}`)}
        draft={draft()}
        view={view()}
        open={openDraftId() === draft().id}
        editsInPlace={editsInPlace()}
        phoneLayout={props.isMobile}
        imagePaste={imagePasteFor(draft().id)}
        onToggle={() => toggle(target, draft(), view())}
        onClose={() => {
          if (openId() === draft().id) openId.set(null);
        }}
        onRemove={() => {
          props.quoteHighlights?.focusMark(null);
          props.removeDraft?.(target, draft().id);
          removeScreenshotFile(draft());
        }}
        onRemoveScreenshot={() => {
          const current = draft();
          if (!props.updateDraft?.(target, current.id, { screenshot: undefined, code: withoutBrowserAnnotationScreenshot(current.code) })) return;
          removeScreenshotFile(current);
        }}
        onSaveComment={(text) => saveComment(target, draft(), text)}
        composing={draft().composing === true}
        onComposeText={(text) => props.updateDraft?.(target, draft().id, { text }) ?? false}
        onComposeFinish={() => {
          const stored = (props.drafts ?? EMPTY_DRAFTS).find((item) => item.id === draft().id);
          if (!stored?.text.trim()) props.removeDraft?.(target, draft().id);
          else props.updateDraft?.(target, draft().id, { composing: false });
        }}
        onComposeCancel={() => props.removeDraft?.(target, draft().id)}
        onFocusQuote={props.quoteHighlights && draft().source === "chat-quote"
          ? (focused) => props.quoteHighlights?.focusMark(focused ? draft().id : null)
          : null}
        onRevealQuote={revealAnchor()
          ? () => {
            const anchor = revealAnchor();
            if (anchor) props.quoteHighlights?.reveal(draft().fileLabel, anchor);
          }
          : null}
        onOpenSource={props.openCommentSource?.canOpen(draft()) ? () => props.openCommentSource?.open(draft()) : null}
        openSourceLabel={opensDiff(draft().origin) ? t("chat.toolPart.openFileDiff") : t("chat.toolPart.openFile")}
        attachmentFilenames={attachmentFilenames()}
        onOpenScreenshot={draft().screenshot && attachmentFilenames().includes(draft().screenshot ?? "")
          ? () => props.onOpenAttachment(draft().screenshot ?? "")
          : null}
      />
    );
  };

  return (
    <If when={props.draftTarget && drafts().length > 0 ? props.draftTarget : null}>
      {(target) => (
        <View ref={(node) => list.set(node)} testID={props.testID} class="pt-1.5">
          <ScrollableOverlay
            outerClass={`max-h-[${Math.round(windowSize().height * 0.4)}px]`}
            class="flex flex-col gap-0.5"
            contentClass="gap-0.5"
            disableHorizontal
            fillContainer={false}
          >
            <Each of={folded().visible} key={(draft) => draft.id}>
              {(draft) => renderRow(target(), draft)}
            </Each>
          </ScrollableOverlay>
          <If when={folded().hiddenCount > 0 || showAll()}>
            <View
              testID={id("more")}
              role="button"
              class="ms-1.5 mt-[3px] self-start py-0.5 text-[12px] leading-[17px] text-muted-foreground transition-colors hover:text-foreground"
              onPress={() => showAll.set(!showAll())}
            >
              <Text>{showAll() ? t("chat.chatInput.context.showLess") : t("chat.chatInput.context.more", { count: folded().hiddenCount })}</Text>
            </View>
          </If>
          <If when={watchesOutside() ? list() : null}>
            {(anchor) => <Overlay anchor={anchor()} onPressOutside={() => openId.set(null)} class="pointer-events-none size-0" />}
          </If>
        </View>
      )}
    </If>
  );
}
