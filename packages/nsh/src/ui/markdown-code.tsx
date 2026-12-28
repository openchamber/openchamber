import { cleanup, Clipboard, computed, context, effect, Scroll, signal, Text, View } from "nsh";
import type { ClipboardWrite, JSX, Modifiers } from "nsh";

import type { ChatSurfaceMode } from "@/components/chat/chatSurfaceContextValue";
import { isSuggestionLanguage, suggestionPatch } from "@/components/chat/markdown/markdownSuggestion";
import type { ReviewCommentExcerpt } from "@/lib/api/types";
import { isRunnableLanguage } from "@/lib/opencode/reply-command";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { takesPointerClass } from "./dropdown-menu/menu-held-area";
import { Icon } from "./icon";
import { MarkdownDiff } from "./markdown-diff";
import { opensExternally } from "./markdown-file-references";
import { MarkdownFileReferencesContext } from "./markdown-link";
import { rowTooltip } from "./row-tooltip";

export type MarkdownCodeNode = { children: readonly { type: string; value?: string }[] };

export type HighlightToken = {
  content: string;
  color?: string;
  bgColor?: string;
  htmlAttrs?: Readonly<Record<string, string>>;
};

export type RenderedCommand = { button: JSX.Element; output: JSX.Element };

export type ReplyCommandCodeProps = {
  reply: { sessionId: string; messageId: string };
  directory: string;
  language: string;
  source: string;
  children: (command: RenderedCommand) => JSX.Element;
};

export type MarkdownCodePresentation = {
  directory: string;
  fileNavigation: boolean;
  purpose?: "copy" | "image";
  uiBlocks: boolean;
  svgFences: boolean;
  settledReply: { sessionId: string; messageId: string } | null;
  onExportCode?: (source: string, language: string) => void;
};

export type DefaultCodeProps = {
  className?: string;
  node?: MarkdownCodeNode;
  children?: JSX.Element;
  onSvgFailure?: () => void;
};

export type MarkdownCodeProps = {
  className?: string;
  node?: MarkdownCodeNode;
  children?: JSX.Element;
  presentation?: MarkdownCodePresentation;
  surface?: ChatSurfaceMode;
  incomplete?: boolean;
  highlightedLines?: readonly (readonly HighlightToken[])[];
  suggestion?: { excerpt: ReviewCommentExcerpt | null } | null;
  replyCommandCode?: (props: ReplyCommandCodeProps) => JSX.Element;
  renderDefaultCode?: (props: DefaultCodeProps) => JSX.Element;
  canRenderMarkdownSvg?: (source: string) => boolean;
  openMarkdownFile?: (raw: string, path: string | undefined, external: boolean) => void;
  testID?: string;
};

const DEFAULT_PRESENTATION: MarkdownCodePresentation = {
  directory: "",
  fileNavigation: false,
  uiBlocks: false,
  svgFences: false,
  settledReply: null,
};

const COPY_FEEDBACK_MS = 2000;
export const MarkdownClipboard = context({
  write: (source: string): Promise<ClipboardWrite> => Clipboard.writeText(source),
  scheduleReset: (callback: () => void) => {
    const timer = setTimeout(callback, COPY_FEEDBACK_MS);
    return () => clearTimeout(timer);
  },
});

const CODE_TEXT = "font-mono text-[12px] leading-[23px]";

const PRESSED_TEXT = "text-interactive-selection-foreground hover:text-interactive-selection-foreground";

const languageOf = (className: string | undefined): string => /language-([^\s]+)/.exec(className ?? "")?.[1] ?? "";

const textOf = (node: MarkdownCodeNode | undefined): string =>
  node?.children.map((child) => (child.type === "text" ? child.value ?? "" : "")).join("") ?? "";

const sourceOf = (node: MarkdownCodeNode | undefined): string => textOf(node).replace(/\n$/, "");

export function MarkdownCode(props: MarkdownCodeProps) {
  const presentation = () => props.presentation ?? DEFAULT_PRESENTATION;
  const runnable = () => {
    const reply = presentation().settledReply;
    return reply !== null && props.surface !== "peek"
      && isRunnableLanguage(languageOf(props.className)) && sourceOf(props.node).trim().length > 0;
  };
  return () => {
    const reply = presentation().settledReply;
    const ReplyCommandCode = props.replyCommandCode;
    if (!runnable() || !reply || !ReplyCommandCode) return <MarkdownCodeBlock {...props} command={null} />;
    return (
      <ReplyCommandCode
        reply={reply}
        directory={presentation().directory}
        language={languageOf(props.className)}
        source={sourceOf(props.node)}
      >
        {(command: RenderedCommand) => <MarkdownCodeBlock {...props} command={command} />}
      </ReplyCommandCode>
    );
  };
}

function MarkdownCodeBlock(props: MarkdownCodeProps & { command: RenderedCommand | null }) {
  const presentation = () => props.presentation ?? DEFAULT_PRESENTATION;
  const wrap = select(useUIStore, (state) => state.codeBlockLineWrap);
  const failedSvg = signal<string | null>(null);
  const language = () => languageOf(props.className);
  const suggestion = () => props.suggestion !== null && props.suggestion !== undefined && isSuggestionLanguage(language());
  const proposal = () => language().toLowerCase() === "diff" || suggestion();
  const code = () => textOf(props.node);
  const copySource = () => sourceOf(props.node);
  const incomplete = () => props.incomplete === true;
  const customRenderer = () => language() === "mermaid" || (language() === "openui-lang" && presentation().uiBlocks);

  effect(() => {
    const { purpose, onExportCode } = presentation();
    if (!purpose || customRenderer() || !onExportCode) return;
    onExportCode(code(), language());
  });

  const svg = computed(() => language() === "svg" && presentation().svgFences
    && (props.canRenderMarkdownSvg?.(code()) ?? false) && failedSvg() !== code());

  const headerLabel = () => (suggestion()
    ? t("chat.markdown.suggestion.title")
    : proposal() ? t("markdownRenderer.code.proposal") : language().toLowerCase() || "text");

  const files = MarkdownFileReferencesContext();
  // Without a presentation, the document's file references stand for React's fileNavigation.
  const fileNavigation = () => (props.presentation ? props.presentation.fileNavigation : files !== null);
  // React's activateMarkdownFile: the open-externally modifier opens the file in the system.
  const openFile = (token: HighlightToken, modifiers: Modifiers) => {
    const raw = token.htmlAttrs?.["data-openchamber-file-ref"];
    if (!fileNavigation() || !raw) return;
    const path = token.htmlAttrs?.["data-openchamber-file-path"];
    const external = opensExternally(modifiers);
    if (props.openMarkdownFile) props.openMarkdownFile(raw, path, external);
    else files?.open(raw, path ?? null, external);
  };

  return () => {
    if (svg()) {
      return props.renderDefaultCode?.({
        className: props.className,
        node: props.node,
        children: props.children,
        onSvgFailure: () => failedSvg.set(code()),
      }) ?? null;
    }
    if (customRenderer()) {
      return props.renderDefaultCode?.({ className: props.className, node: props.node, children: props.children }) ?? null;
    }
    const purpose = presentation().purpose;
    const runButton = props.command !== null;
    return (
      <View testID={props.testID} class="my-[0.65rem] w-full min-w-0">
        <View
          class="relative w-full min-w-0 flex-col overflow-hidden rounded-[16px] border border-border/80 bg-surface-elevated text-surface-elevated-foreground"
          style={{ direction: "ltr" }}
        >
          <View
            class={`min-h-8 w-full flex-row items-center justify-between border-b border-border/70 py-1.5 ps-3 ${runButton ? "pe-[7.25rem]" : "pe-[5.25rem]"} text-[13px] leading-[17.33px] text-surface-foreground`}
          >
            <Text class="font-mono lowercase">{headerLabel()}</Text>
          </View>
          {purpose ? null : (
            <View class="absolute top-0 end-0 h-8 flex-row items-center" style={{ pointerEvents: "box-none" }}>
              <MarkdownCodeActions source={copySource()} proposal={proposal()} command={props.command?.button} wrap={wrap()} testID={props.testID} />
            </View>
          )}
          {proposal() && !purpose ? (
            <View class="w-full min-w-0 pe-2.5 pointer-coarse:pe-0">
              <MarkdownDiff
                source={suggestion() ? suggestionPatch(copySource(), props.suggestion?.excerpt ?? null) : copySource()}
                incomplete={incomplete()}
              />
            </View>
          ) : (
            <MarkdownCodeBody source={copySource()} lines={props.highlightedLines} wrap={wrap()} onFilePress={openFile} />
          )}
          {props.command?.output}
        </View>
      </View>
    );
  };
}

function CodeLine(props: { tokens: readonly HighlightToken[]; number: number; wrap: boolean; onFilePress: (token: HighlightToken, modifiers: Modifiers) => void }) {
  const empty = () => props.tokens.length === 0 || (props.tokens.length === 1 && props.tokens[0]?.content === "");
  return (
    <View class="flex-row">
      <View class="w-11 shrink-0 flex-row">
        <Text class={`w-[1.1875rem] text-end tabular-nums text-muted-foreground/45 ${CODE_TEXT}`}>{String(props.number)}</Text>
      </View>
      <Text class={`${props.wrap ? "min-w-0 flex-1" : "shrink-0 whitespace-nowrap"} ${CODE_TEXT}`}>
        {empty() ? "" : props.tokens.map((token) => (
          <Text
            style={{ color: token.color, backgroundColor: token.bgColor }}
            onPress={token.htmlAttrs?.["data-openchamber-file-ref"] ? (event) => props.onFilePress(token, event.modifiers) : undefined}
          >
            {token.content}
          </Text>
        ))}
      </Text>
    </View>
  );
}

function MarkdownCodeBody(props: {
  source: string;
  lines?: readonly (readonly HighlightToken[])[];
  wrap: boolean;
  onFilePress: (token: HighlightToken, modifiers: Modifiers) => void;
}) {
  const lines = () => props.lines ?? props.source.split("\n").map((content) => [{ content }]);
  const code = () => (
    <View class="py-2.5 ps-3 pe-[calc(0.75rem+10px)] pointer-coarse:pe-3" selectable>
      {lines().map((tokens, index) => (
        <CodeLine tokens={tokens} number={index + 1} wrap={props.wrap} onFilePress={props.onFilePress} />
      ))}
    </View>
  );
  return () => (props.wrap ? code() : <Scroll horizontal class="w-full min-w-0">{code()}</Scroll>);
}

function MarkdownCodeActions(props: { source: string; proposal: boolean; command?: JSX.Element; wrap: boolean; testID?: string }) {
  const clipboard = MarkdownClipboard();
  const copied = signal(false);
  let disposed = false;
  let cancelReset: (() => void) | undefined;
  cleanup(() => {
    disposed = true;
    cancelReset?.();
  });
  const copy = async (source: string) => {
    let result: ClipboardWrite;
    try {
      result = await clipboard.write(source);
    } catch {
      return;
    }
    if (disposed || result === "failed") return;
    copied.set(true);
    cancelReset?.();
    cancelReset = clipboard.scheduleReset(() => copied.set(false));
  };
  const wrapLabel = () => t(props.wrap ? "markdownRenderer.code.actions.disableWrapTitle" : "markdownRenderer.code.actions.enableWrapTitle");
  const copyLabel = () => t(copied() ? "markdownRenderer.code.actions.copiedTitle" : "markdownRenderer.code.actions.copyTitle");
  const ACTION = "min-h-6 min-w-6 p-1 bg-transparent hover:bg-transparent";
  return (
    <View class={`${takesPointerClass()} shrink-0 flex-row items-center gap-0.5 px-1.5 py-1`}>
      {props.command}
      {props.proposal ? null : (
        <View tooltip={rowTooltip(wrapLabel())}>
          <Button
            testID={props.testID ? `${props.testID}-wrap` : undefined}
            variant="ghost"
            size="xs"
            class={`${ACTION} ${props.wrap ? PRESSED_TEXT : ""}`}
            accessibilityLabel={wrapLabel()}
            pressed={props.wrap}
            onPress={() => useUIStore.getState().setCodeBlockLineWrap(!props.wrap)}
          >
            <Icon name="text-wrap" class="size-3.5" />
          </Button>
        </View>
      )}
      <View tooltip={rowTooltip(copyLabel())}>
        <Button
          testID={props.testID ? `${props.testID}-copy` : undefined}
          variant="ghost"
          size="xs"
          class={ACTION}
          accessibilityLabel={copyLabel()}
          onPress={() => void copy(props.source)}
        >
          <Icon name={copied() ? "check" : "file-copy"} class="size-3.5" />
        </Button>
      </View>
    </View>
  );
}
