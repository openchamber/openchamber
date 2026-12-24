import { computed, effect, Overlay, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { ChatQuoteHighlightApi, ChatQuoteMark } from "@/components/chat/hooks/chatQuoteHighlightStore";
import type { MobileCommentDraftController } from "@/components/chat/composer/comment/mobileCommentDraft";
import type { CommentImagePaste } from "@/components/comments/useCommentImagePaste";
import { foldContextRows } from "@/components/chat/composer/ui/contextRowFold";
import { isWholeFileComment } from "@/components/comments/wholeFileComment";
import { readBrowserAnnotationPrompt, withoutBrowserAnnotationComment, withoutBrowserAnnotationScreenshot } from "@/lib/browser/annotationPrompt";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchorContract";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { dominantTextDirection } from "@/lib/i18n/textDirection";
import { chatQuoteExcerpt, quoteDisplayText } from "@/lib/messages/quoteDisplayText";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProvider } from "@/lib/source-control/types";
import type { InlineCommentDraft, InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { t } from "../lib/i18n";
import { withAttachmentChips } from "./attachment-citation-chips";
import { ChatQuoteBody } from "./chat-quote-body";
import { cx } from "./class-names";
import { CommentTextEditor } from "./comment-text-editor";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";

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

const QUOTE_BAR_CLASS = "border-s-3 border-primary/45 ps-2.5";

const ROW_ACTION_CLASS =
  "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-interactive-hover hover:text-foreground";

const SCREENSHOT_CHIP_CLASS =
  "mx-px h-[16px] max-w-full flex-row items-center gap-1 whitespace-nowrap rounded-md border border-edge bg-background/50 px-1.5 text-[12.25px] leading-none text-foreground cursor-pointer transition-colors hover:border-foreground/40";

const EMPTY_DRAFTS: readonly InlineCommentDraft[] = [];
const EMPTY_FILES: readonly ComposerContextAttachedFile[] = [];

type RowView = {
  icon: IconName;
  iconClass?: string;
  title: string;
  snippet: string;
  quote: string;
  quoteContent?: JSX.Element;
  mono: boolean;
  comment: string;
  editable: boolean;
};

const basename = (path: string): string => {
  const segments = path.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? path;
};

const firstLine = (text: string): string => text.trim().split("\n")[0] ?? "";

const textDirection = (text: string) => dominantTextDirection(text.match(/\p{L}/u)?.[0]);

const location = (file: string, start: number, end: number): string => {
  if (start <= 0) return file;
  return start === end ? `${file}:${start}` : `${file}:${start}-${end}`;
};

const opensDiff = (origin: DiffCommentOrigin | undefined): boolean => Boolean(origin && origin.kind !== "working-tree");

const isTextNode = (node: string | JSX.Element): node is string => node === String(node);

const noImagePaste = (): CommentImagePaste => ({
  takePastedImages: () => null,
  attachCitedImages: () => Promise.resolve(),
  discardPastedImages: () => undefined,
  snapshotPastedImages: () => new Map(),
  adoptPastedImages: () => undefined,
  pendingFilenames: new Set(),
});

let publisherCount = 0;

type DraftRowProps = {
  draft: InlineCommentDraft;
  view: RowView;
  open: boolean;
  editsInPlace: boolean;
  phoneLayout: boolean;
  onToggle: () => void;
  onClose: () => void;
  onRemove: () => void;
  onSaveComment: (text: string) => boolean;
  composing: boolean;
  onComposeText: (text: string) => boolean;
  onComposeFinish: () => void;
  onComposeCancel: () => void;
  onFocusQuote: ((focused: boolean) => void) | null;
  onRevealQuote: (() => void) | null;
  onOpenSource: (() => void) | null;
  openSourceLabel: string;
  attachmentFilenames: readonly string[];
  onOpenScreenshot: (() => void) | null;
  onRemoveScreenshot: () => void;
  imagePaste: CommentImagePaste;
  testID?: string;
};

function DraftRow(props: DraftRowProps) {
  const typedText = signal<string | null>(null);
  const editText = () => typedText() ?? props.view.comment;
  const editing = computed(() => props.open && (props.editsInPlace || props.composing) && props.view.editable);
  const writeThrough = () => editing() && props.composing;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  let settled = false;
  let composeRejected = false;
  let pressHoldsFocus = false;

  effect(() => {
    if (!editing()) return;
    settled = false;
    untracked(() => typedText.set(null));
  });

  const commitEdit = () => {
    if (settled) return;
    const text = editText();
    if (text !== props.view.comment && !props.onSaveComment(text)) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }
    settled = true;
    void props.imagePaste.attachCitedImages(text);
    props.onClose();
  };
  const cancelEdit = () => {
    settled = true;
    props.imagePaste.discardPastedImages();
    props.onClose();
  };
  const composeText = (text: string) => {
    if (props.onComposeText(text)) {
      typedText.set(null);
      composeRejected = false;
      return;
    }
    typedText.set(text);
    if (!composeRejected) toast.error(t("inlineComment.toast.noRoom"));
    composeRejected = true;
  };
  const finishComposing = () => {
    if (settled) return;
    const text = editText();
    if (text !== props.view.comment && !props.onComposeText(text)) {
      toast.error(t("inlineComment.toast.noRoom"));
      return;
    }
    settled = true;
    void props.imagePaste.attachCitedImages(text);
    props.onComposeFinish();
  };
  const cancelComposing = () => {
    settled = true;
    props.imagePaste.discardPastedImages();
    props.onComposeCancel();
  };
  const finish = () => (writeThrough() ? finishComposing() : commitEdit());
  const cancel = () => (writeThrough() ? cancelComposing() : cancelEdit());

  const hasComment = () => props.view.comment.trim().length > 0;
  const commentParts = computed<Array<string | JSX.Element>>(() => withAttachmentChips(firstLine(props.view.comment), props.attachmentFilenames, `row-${props.draft.id}`));
  const focusQuote = (focused: boolean) => props.onFocusQuote?.(focused);

  const holdFocus = () => {
    pressHoldsFocus = editing();
  };
  const releaseFocus = () => {
    pressHoldsFocus = false;
  };

  const actions = () => (
    <View
      testID={id("actions")}
      class={cx(
        "flex shrink-0 items-center gap-0.5 transition-opacity",
        !props.open && !props.phoneLayout && "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      <If when={props.onRevealQuote && !props.open}>
        <View
          testID={id("reveal")}
          role="button"
          class={ROW_ACTION_CLASS}
          tooltip={rowTooltip(t("chat.message.context.showQuoteSource"))}
          accessibilityLabel={t("chat.message.context.showQuoteSource")}
          onPress={() => props.onRevealQuote?.()}
        >
          <Icon name="arrow-up" class="h-3.5 w-3.5" />
        </View>
      </If>
      <View
        testID={id("remove")}
        role="button"
        class={ROW_ACTION_CLASS}
        tooltip={rowTooltip(t("chat.chatInput.contextPreview.remove"))}
        accessibilityLabel={t("chat.chatInput.contextPreview.remove")}
        onPress={() => {
          if (editing()) {
            settled = true;
            props.imagePaste.discardPastedImages();
          }
          props.onRemove();
        }}
      >
        <Icon name="close" class="h-3.5 w-3.5" />
      </View>
    </View>
  );

  return (
    <>
      <If when={!props.open}>
        <View
          testID={props.testID}
          class="group flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1.5 text-sm hover:bg-interactive-hover pointer-coarse:h-9"
          role="button"
          accessibilityLabel={props.view.title}
          accessibilityState={{ expanded: false }}
          onPress={() => props.onToggle()}
          onMouseEnter={() => focusQuote(true)}
          onMouseLeave={() => focusQuote(false)}
        >
          <View class="h-4 w-[3px] shrink-0 rounded-full bg-primary/45" accessibilityElementsHidden />
          <Icon name={props.view.icon} class={cx("h-3.5 w-3.5 shrink-0 text-muted-foreground", props.view.iconClass)} />
          <If when={props.phoneLayout && props.onOpenSource}>
            <View
              testID={id("source")}
              role="button"
              class={cx("min-w-0 text-start", props.view.editable ? "max-w-[45%] shrink-0" : "flex-1")}
              accessibilityLabel={props.openSourceLabel}
              onPress={() => props.onOpenSource?.()}
            >
              <Text class="min-w-0 truncate text-muted-foreground underline-offset-2 hover:underline" style={{ direction: textDirection(props.view.snippet) }}>{props.view.snippet}</Text>
            </View>
          </If>
          <If when={!(props.phoneLayout && props.onOpenSource) && !(props.phoneLayout && hasComment())}>
            <Text
              testID={id("snippet")}
              class={cx("min-w-0 truncate text-muted-foreground", props.view.editable ? "max-w-[45%] shrink-0" : "flex-1")}
              style={{ direction: textDirection(props.view.snippet) }}
            >
              {props.view.snippet}
            </Text>
          </If>
          <If when={props.view.editable && hasComment()}>
            <View testID={id("comment")} class="flex min-w-0 flex-1 items-center overflow-hidden whitespace-pre text-foreground" style={{ direction: textDirection(firstLine(props.view.comment)) }}>
              <Each of={commentParts()} key="index">
                {(node, index) => {
                  const part = node();
                  if (!isTextNode(part)) return <View class="flex min-w-[2.5rem] shrink">{part}</View>;
                  return (
                    <Text class={cx("min-w-0 truncate whitespace-pre", index() < commentParts().length - 1 ? "shrink-0 max-w-[60%]" : "shrink")}>
                      {part}
                    </Text>
                  );
                }}
              </Each>
            </View>
          </If>
          <If when={props.view.editable && !hasComment()}>
            <Text testID={id("placeholder")} class="min-w-0 flex-1 truncate text-muted-foreground">
              {t("chat.textSelection.comment.placeholder")}
            </Text>
          </If>
          <If when={props.onOpenScreenshot && props.draft.screenshot}>
            <View accessibilityLabel={props.draft.screenshot}>
              <Icon testID={id("screenshot-icon")} name="image" class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </View>
          </If>
          {actions()}
        </View>
      </If>
      <If when={props.open}>
        <View
          testID={props.testID}
          class="rounded-lg bg-oc-tile px-1.5 py-1.5"
          onFocusOut={() => {
            if (editing() && !pressHoldsFocus) finish();
          }}
          onMouseEnter={() => focusQuote(true)}
          onMouseLeave={() => focusQuote(false)}
        >
          <View
            testID={id("header")}
            class="flex min-w-0 cursor-pointer items-center gap-1.5 text-xs text-muted-foreground"
            role="button"
            accessibilityLabel={props.view.title}
            accessibilityState={{ expanded: true }}
            onPress={() => (editing() ? finish() : props.onToggle())}
            onTouchStartCapture={holdFocus}
            onTouchEndCapture={releaseFocus}
            onTouchCancelCapture={releaseFocus}
          >
            <Icon name={props.view.icon} class={cx("ms-1.5 h-3.5 w-3.5 shrink-0", props.view.iconClass)} />
            <If when={props.onOpenSource}>
              <View
                testID={id("source")}
                role="button"
                class="min-w-0 flex-1 text-start"
                accessibilityLabel={props.openSourceLabel}
                onPress={() => props.onOpenSource?.()}
              >
                <Text class="min-w-0 truncate underline-offset-2 hover:underline">{props.view.title}</Text>
              </View>
            </If>
            <If when={!props.onOpenSource}>
              <Text testID={id("title")} class="min-w-0 flex-1 truncate">{props.view.title}</Text>
            </If>
            {actions()}
          </View>
          <If when={props.view.quote.trim()}>
            <View
              testID={id("quote")}
              role={props.onRevealQuote ? "button" : undefined}
              accessibilityLabel={props.onRevealQuote ? t("chat.message.context.showQuoteSource") : undefined}
              class={cx(
                "mx-1.5 mt-1 max-h-60 overflow-hidden text-muted-foreground",
                QUOTE_BAR_CLASS,
                props.onRevealQuote && "cursor-pointer hover:text-foreground",
              )}
              onPress={props.onRevealQuote ? () => props.onRevealQuote?.() : undefined}
              onTouchStartCapture={holdFocus}
              onTouchEndCapture={releaseFocus}
              onTouchCancelCapture={releaseFocus}
            >
              <Text class={cx("whitespace-pre-wrap break-words", props.view.mono ? "font-mono text-xs leading-5" : "text-sm")}>
                {props.view.quoteContent ?? props.view.quote}
              </Text>
            </View>
          </If>
          <If when={props.onOpenScreenshot && props.draft.screenshot}>
            {(screenshot) => (
              <View testID={id("screenshot")} class="group mx-1.5 mt-1.5 flex min-w-0 items-center gap-0.5">
                <View
                  testID={id("screenshot-chip")}
                  role="button"
                  class={SCREENSHOT_CHIP_CLASS}
                  accessibilityLabel={String(screenshot())}
                  onPress={() => props.onOpenScreenshot?.()}
                  onTouchStartCapture={holdFocus}
                  onTouchEndCapture={releaseFocus}
                  onTouchCancelCapture={releaseFocus}
                >
                  <FileTypeIcon filePath={String(screenshot())} class="h-[13.475px] w-[13.475px] shrink-0" />
                  <Text class="min-w-0 truncate leading-normal">{String(screenshot())}</Text>
                </View>
                <View
                  testID={id("remove-screenshot")}
                  role="button"
                  class={cx(ROW_ACTION_CLASS, "opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100")}
                  tooltip={rowTooltip(t("chat.chatInput.contextPreview.removeScreenshot"))}
                  accessibilityLabel={t("chat.chatInput.contextPreview.removeScreenshot")}
                  onPress={() => props.onRemoveScreenshot()}
                  onTouchStartCapture={holdFocus}
                  onTouchEndCapture={releaseFocus}
                  onTouchCancelCapture={releaseFocus}
                >
                  <Icon name="close" class="h-3.5 w-3.5" />
                </View>
              </View>
            )}
          </If>
          <If when={editing()}>
            <View testID={id("editor")} class="mx-1.5 mt-1.5">
              <CommentTextEditor
                value={editText()}
                onChange={(value: string) => (writeThrough() ? composeText(value) : typedText.set(value))}
                onSubmit={finish}
                onCancel={cancel}
                holdsFocus={() => pressHoldsFocus}
                enterSubmits
                imagePaste={props.imagePaste}
                placeholder={t("chat.textSelection.comment.placeholder")}
                aria-label={props.view.title}
                className="text-sm leading-5 text-foreground"
              />
            </View>
          </If>
          <If when={!editing() && props.view.comment.trim()}>
            <Text testID={id("comment")} class="mx-1.5 mt-1.5 whitespace-pre-wrap break-words text-sm text-foreground">
              {withAttachmentChips(props.view.comment, props.attachmentFilenames, `row-${props.draft.id}`)}
            </Text>
          </If>
        </View>
      </If>
    </>
  );
}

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
