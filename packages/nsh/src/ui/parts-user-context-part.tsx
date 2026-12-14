import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { isWholeFileComment } from "@/components/comments/wholeFileComment";
import { readBrowserAnnotationPrompt } from "@/lib/browser/annotationPrompt";
import type { ChatQuoteAnchor } from "@/lib/chatQuoteAnchor";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import type { ContextPartPayload } from "@/lib/messages/contextParts";
import { chatQuoteExcerpt, quoteDisplayText } from "@/lib/messages/quoteDisplayText";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";

import { t } from "../lib/i18n";
import { withAttachmentChips } from "./attachment-citation-chips";
import { ChatQuoteBody } from "./chat-quote-body";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { ReceivedPageCard } from "./received-page-card";
import { TooltipContent } from "./tooltip";

type CommentSourceTarget = {
  fileLabel: string;
  startLine: number;
  side?: "original" | "modified";
  origin?: DiffCommentOrigin;
};

export type OpenCommentSource = {
  canOpen(comment: { source: "diff" | "file" | "plan" | "file-quote"; origin?: DiffCommentOrigin }): boolean;
  open(comment: CommentSourceTarget): void;
  opensDiff(origin: DiffCommentOrigin | undefined): boolean;
};

export type QuoteHighlights = {
  reveal(messageId: string, anchor: ChatQuoteAnchor): void;
};

export type UserContextPartProps = {
  payload: ContextPartPayload;
  collapsed?: boolean;
  onExpand?: () => void;
  attachmentFilenames: readonly string[];
  openCommentSource?: OpenCommentSource;
  changeRequestTerm?: (provider: string | null) => ChangeRequestTerm;
  fileWithDiffCommentOrigin?: (file: string, origin: DiffCommentOrigin | undefined) => string;
  quoteHighlights?: QuoteHighlights | null;
  legacyChatQuoteAnchor?: (quote: string) => ChatQuoteAnchor;
  testID?: string;
};

type ContextCardProps = {
  icon: "chat-1" | "terminal" | "global" | "git-pull-request" | "close-circle";
  summary: string;
  title?: string;
  body: string;
  bodyContent?: JSX.Element;
  bodyDir?: "ltr" | "rtl" | "auto";
  text: string;
  mono?: boolean;
  captionless?: boolean;
  collapsed?: boolean;
  onExpand?: () => void;
  reveal?: { label: string; onReveal: () => void };
  openSource?: { label: string; onOpen: () => void };
  attachmentFilenames: readonly string[];
  testID?: string;
};

const QUOTE_BAR_CLASS = "border-s-3 border-primary/45 ps-3";

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

const tooltipOf = (label: string | undefined) => (label ? <TooltipContent><Text>{label}</Text></TooltipContent> : undefined);

const CARD_ICONS = {
  "chat-1": () => <Icon name="chat-1" class="h-3.5 w-3.5 shrink-0" />,
  terminal: () => <Icon name="terminal" class="h-3.5 w-3.5 shrink-0" />,
  global: () => <Icon name="global" class="h-3.5 w-3.5 shrink-0" />,
  "git-pull-request": () => <Icon name="git-pull-request" class="h-3.5 w-3.5 shrink-0" />,
  "close-circle": () => <Icon name="close-circle" class="h-3.5 w-3.5 shrink-0" />,
};

function ContextCard(props: ContextCardProps) {
  const expanded = signal(false);
  const hasBody = () => props.body.trim().length > 0;
  const hasText = () => props.text.trim().length > 0;
  const showCaption = () => !props.captionless || !hasBody();

  const caption = () => (
    <View testID={part(props.testID, "caption")} class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      {CARD_ICONS[props.icon]()}
      <Text class="truncate text-xs text-muted-foreground">{props.summary}</Text>
      {props.openSource && !props.collapsed ? (
        <View
          testID={part(props.testID, "open-source")}
          role="button"
          accessibilityLabel={props.openSource.label}
          tooltip={tooltipOf(props.openSource.label)}
          onPress={() => props.openSource?.onOpen()}
          class="size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
        >
          <Icon name="external-link" class="size-3.5" />
        </View>
      ) : null}
    </View>
  );

  const comment = () =>
    hasText() ? (
      <Text
        testID={part(props.testID, "comment")}
        class={cx("mt-1.5 font-sans text-sm text-surface-foreground", props.collapsed ? "truncate" : "")}
      >
        {withAttachmentChips(props.text.trim(), props.attachmentFilenames, "comment")}
      </Text>
    ) : null;

  const activateQuote = () => {
    if (props.reveal) props.reveal.onReveal();
    else expanded.set(!expanded());
  };

  return (
    <If
      when={!props.collapsed}
      else={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={showCaption() ? undefined : props.summary}
          tooltip={tooltipOf(props.title)}
          onPress={() => props.onExpand?.()}
          class="my-3 min-w-0 max-w-full"
        >
          <View testID={part(props.testID, "quote")} class={QUOTE_BAR_CLASS}>
            {showCaption() ? (
              caption()
            ) : (
              <Text class="truncate text-sm text-muted-foreground">{props.body.trim().split("\n")[0]}</Text>
            )}
          </View>
          {comment()}
        </View>
      }
    >
      <View testID={props.testID} class="my-3 min-w-0 max-w-full">
        <View
          testID={part(props.testID, "quote")}
          role={hasBody() ? "button" : undefined}
          accessibilityLabel={hasBody() && !showCaption() ? props.summary : undefined}
          accessibilityState={hasBody() && !props.reveal ? { expanded: expanded() } : undefined}
          focusable={hasBody()}
          tooltip={tooltipOf(props.reveal?.label ?? props.title)}
          onPress={hasBody() ? activateQuote : undefined}
          class={cx(
            "min-w-0",
            QUOTE_BAR_CLASS,
            props.reveal && hasBody() ? "text-muted-foreground transition-colors hover:text-foreground" : "",
          )}
        >
          {showCaption() ? caption() : null}
          {hasBody() ? (
            <Text
              testID={part(props.testID, "body")}
              style={props.bodyDir && props.bodyDir !== "auto" ? { writingDirection: props.bodyDir } : undefined}
              class={cx(
                !props.reveal ? "text-muted-foreground" : "",
                props.mono ? "font-mono text-xs leading-5" : "text-sm",
                showCaption() ? "mt-1" : "",
                !expanded() ? "line-clamp-4" : "",
              )}
            >
              {props.bodyContent ?? props.body}
            </Text>
          ) : null}
        </View>
        {comment()}
      </View>
    </If>
  );
}

const basename = (path: string): string => {
  const segments = path.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? path;
};

export default function UserContextPart(props: UserContextPartProps) {
  return () => {
    const payload = props.payload;
    const shared = {
      collapsed: props.collapsed,
      onExpand: props.onExpand,
      attachmentFilenames: props.attachmentFilenames,
      testID: props.testID,
    };
    const withOrigin = (file: string, origin: DiffCommentOrigin | undefined) => props.fileWithDiffCommentOrigin?.(file, origin) ?? file;
    const term = (provider: string | null | undefined) => props.changeRequestTerm?.(provider ?? null) ?? "pullRequest";
    const opener = props.openCommentSource;

    switch (payload.kind) {
      case "code-comment": {
        const file = withOrigin(basename(payload.fileLabel), payload.origin);
        const fullFile = withOrigin(payload.fileLabel, payload.origin);
        const wholeFile = isWholeFileComment(payload);
        const summary = wholeFile
          ? t("chat.message.context.codeCommentFile", { file })
          : payload.startLine === payload.endLine
            ? t("chat.message.context.codeCommentLine", { file, line: payload.startLine })
            : t("chat.message.context.codeComment", { file, start: payload.startLine, end: payload.endLine });
        const fullTitle = wholeFile
          ? t("chat.message.context.codeCommentFile", { file: fullFile })
          : payload.startLine === payload.endLine
            ? t("chat.message.context.codeCommentLine", { file: fullFile, line: payload.startLine })
            : t("chat.message.context.codeComment", { file: fullFile, start: payload.startLine, end: payload.endLine });
        return (
          <ContextCard
            icon="chat-1"
            summary={summary}
            title={fullTitle}
            body={payload.code}
            text={payload.text}
            mono
            openSource={
              opener?.canOpen(payload)
                ? {
                    label: t(opener.opensDiff(payload.origin) ? "chat.toolPart.openFileDiff" : "chat.toolPart.openFile"),
                    onOpen: () => opener.open(payload),
                  }
                : undefined
            }
            {...shared}
          />
        );
      }
      case "terminal":
        return (
          <ContextCard
            icon="terminal"
            summary={t("chat.message.terminalContext", {
              terminal: payload.terminalLabel,
              start: payload.startLine,
              end: payload.endLine,
            })}
            body={payload.output}
            text=""
            mono
            {...shared}
          />
        );
      case "browser-annotation": {
        const annotation = readBrowserAnnotationPrompt(payload.prompt);
        return (
          <ContextCard
            icon="global"
            summary={t("chat.message.context.browserAnnotation", { page: payload.pageUrl })}
            title={payload.pageUrl}
            body={annotation.texts.join("\n") || annotation.page || ""}
            text={payload.text || annotation.comment || ""}
            {...shared}
          />
        );
      }
      case "pr-comment":
        return (
          <ContextCard
            icon="git-pull-request"
            summary={t(changeRequestCopy("chat.message.context.prComment", term(payload.provider)), { label: payload.label })}
            body={payload.body}
            text={payload.text}
            {...shared}
          />
        );
      case "pr-check":
        return (
          <ContextCard
            icon="close-circle"
            summary={t(changeRequestCopy("chat.message.context.prCheck", term(payload.provider)), { label: payload.label })}
            body={payload.output}
            text={payload.text}
            mono
            {...shared}
          />
        );
      case "file-quote": {
        const file = basename(payload.fileLabel);
        const summary =
          payload.startLine != null && payload.endLine != null
            ? payload.startLine === payload.endLine
              ? t("chat.message.context.codeCommentLine", { file, line: payload.startLine })
              : t("chat.message.context.codeComment", { file, start: payload.startLine, end: payload.endLine })
            : t("chat.message.context.fileQuote", { file });
        return (
          <ContextCard
            icon="chat-1"
            summary={summary}
            title={payload.fileLabel}
            body={payload.quote}
            text={payload.text}
            openSource={
              opener?.canOpen({ source: "file-quote" })
                ? {
                    label: t("chat.toolPart.openFile"),
                    onOpen: () => opener.open({ fileLabel: payload.fileLabel, startLine: payload.startLine ?? 0 }),
                  }
                : undefined
            }
            {...shared}
          />
        );
      }
      case "chat-quote": {
        const sourceMessageId = payload.messageId;
        const excerpt = chatQuoteExcerpt(payload.quote, payload.anchor);
        const highlights = props.quoteHighlights;
        const anchor = payload.anchor ?? props.legacyChatQuoteAnchor?.(payload.quote);
        return (
          <ContextCard
            icon="chat-1"
            summary={t("chat.message.context.chatQuote")}
            body={quoteDisplayText(payload.quote)}
            bodyContent={<ChatQuoteBody excerpt={excerpt} />}
            bodyDir={excerpt.dir ?? "auto"}
            text={payload.text}
            captionless
            reveal={
              highlights && sourceMessageId && anchor
                ? {
                    label: t("chat.message.context.showQuoteSource"),
                    onReveal: () => highlights.reveal(sourceMessageId, anchor),
                  }
                : undefined
            }
            {...shared}
          />
        );
      }
      case "repository-issue":
      case "repository-discussion":
      case "change-request":
      case "tracker-item":
      case "guest-issue":
      case "guest-pr":
      case "session":
      case "session-message":
      case "lead-return":
        return null;
      case "shared-page":
        return <ReceivedPageCard payload={payload} />;
    }
  };
}
