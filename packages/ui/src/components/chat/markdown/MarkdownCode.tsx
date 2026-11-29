import React from 'react';
import {
  CodeBlockContainer,
  CodeBlockHeader,
  defaultComponents,
  useIsCodeFenceIncomplete,
  type ExtraProps,
  type HighlightToken,
} from 'streamdown';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { PRESSED_CLASS } from '@/components/ui/action-toolbar';
import { useUIStore } from '@/stores/useUIStore';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { MarkdownSvgFailureContext, useMarkdownPresentation, type MarkdownPresentation } from './MarkdownPresentationContext';
import { activateMarkdownFile, useOpenMarkdownFile } from './markdownFileReferences';
import type { MarkdownCodePlugin } from './streamdownCode';
import { MarkdownDiff } from './MarkdownDiff';
import { MarkdownSuggestionContext, isSuggestionLanguage, suggestionPatch } from './markdownSuggestion';
import { useChatSurfaceMode } from '../useChatSurfaceMode';
import { isRunnableLanguage } from '@/lib/opencode/reply-command';
import type { RenderedCommand } from './ReplyCommand';
import { CODE_LINE_CLASS, codeBlockHtml, codeLineHtml, codeLineInnerHtml } from './codeBlockHtml';
import { useSettledCodeLines } from '@/hooks/useSettledCodeLines';
import { useExportMarkdownCode, useMarkdownCodeHighlight } from '@/hooks/useMarkdownCodeHighlight';
import { useMarkdownCopyFeedback } from '@/hooks/useMarkdownCopyFeedback';
import { canRenderMarkdownSvg, useReplyCommandCode } from './markdownCodeSource';

const CodeLine = React.memo(function CodeLine({ tokens }: { tokens: HighlightToken[] }) {
  const empty = tokens.length === 0 || (tokens.length === 1 && tokens[0].content === '');
  return (
    <span className={CODE_LINE_CLASS}>
      {empty ? '\n' : tokens.map((token, index) => {
        const style: React.CSSProperties = {
          ...token.htmlStyle,
          color: token.color,
          backgroundColor: token.bgColor,
        };
        return <span key={index} style={style} {...token.htmlAttrs}>{token.content}</span>;
      })}
    </span>
  );
});

const settledLineMarkup = { line: codeLineHtml, lineContent: codeLineInnerHtml };

function SettledCode({ lines }: { lines: HighlightToken[][] }) {
  const ref = React.useRef<HTMLElement>(null);
  const first = useSettledCodeLines(ref, lines, settledLineMarkup);
  return <code ref={ref} className="[counter-increment:line_0] [counter-reset:line]" dangerouslySetInnerHTML={codeBlockHtml(first)} />;
}

const MarkdownCodeBody = React.memo(function MarkdownCodeBody({ source, language, incomplete, plugin }: {
  source: string;
  language: string;
  incomplete: boolean;
  plugin: MarkdownCodePlugin;
}) {
  const lines = useMarkdownCodeHighlight(source, language, incomplete, plugin);
  const [mountedSettled] = React.useState(!incomplete);

  return (
    <div data-streamdown="code-block-body" data-language={language}>
      <pre>
        {mountedSettled ? (
          <SettledCode lines={lines} />
        ) : (
          <code className="[counter-increment:line_0] [counter-reset:line]">
            {lines.map((tokens, index) => (
              <CodeLine key={index} tokens={tokens} />
            ))}
          </code>
        )}
      </pre>
    </div>
  );
});

type CodeProps = React.ComponentProps<'code'> & ExtraProps;

const languageOf = (className: string | undefined): string => /language-([^\s]+)/.exec(className ?? '')?.[1] ?? '';
const sourceOf = (node: CodeProps['node']): string => (
  node?.children.map((child) => child.type === 'text' ? child.value : '').join('') ?? ''
).replace(/\n$/, '');

function RunnableCode({ reply, ...props }: CodeProps & { reply: NonNullable<MarkdownPresentation['settledReply']> }) {
  const { directory } = useMarkdownPresentation();
  const ReplyCommandCode = useReplyCommandCode();
  if (!ReplyCommandCode) return <MarkdownCodeBlock {...props} command={null} />;
  return (
    <ReplyCommandCode reply={reply} directory={directory} language={languageOf(props.className)} source={sourceOf(props.node)}>
      {(command) => <MarkdownCodeBlock {...props} command={command} />}
    </ReplyCommandCode>
  );
}

export function MarkdownCode(props: CodeProps) {
  const { settledReply } = useMarkdownPresentation();
  const surface = useChatSurfaceMode();
  const runnable = settledReply !== null && surface !== 'peek'
    && isRunnableLanguage(languageOf(props.className)) && sourceOf(props.node).trim().length > 0;
  return runnable ? <RunnableCode {...props} reply={settledReply} /> : <MarkdownCodeBlock {...props} command={null} />;
}

function MarkdownCodeBlock({ children, className, node, command, ...props }: CodeProps & { command: RenderedCommand | null }) {
  const presentation = useMarkdownPresentation();
  const { t } = useI18n();
  const wrap = useUIStore((state) => state.codeBlockLineWrap);
  const incomplete = useIsCodeFenceIncomplete();
  const openFile = useOpenMarkdownFile();
  const [failedSvg, setFailedSvg] = React.useState<string | null>(null);

  const suggestionBase = React.useContext(MarkdownSuggestionContext);
  const language = languageOf(className);
  const suggestion = suggestionBase !== null && isSuggestionLanguage(language);
  const proposal = language.toLowerCase() === 'diff' || suggestion;
  const code = node?.children.map((child) => child.type === 'text' ? child.value : '').join('') ?? '';
  const copySource = sourceOf(node);
  const { purpose, onExportCode } = presentation;
  const customRenderer = language === 'mermaid' || (language === 'openui-lang' && presentation.uiBlocks);
  useExportMarkdownCode(code, language, purpose, customRenderer, onExportCode);

  if (language === 'svg' && presentation.svgFences && canRenderMarkdownSvg(code) && failedSvg !== code) {
    return (
      <MarkdownSvgFailureContext.Provider value={() => setFailedSvg(code)}>
        <defaultComponents.code {...props} node={node} className={className}>
          {children}
        </defaultComponents.code>
      </MarkdownSvgFailureContext.Provider>
    );
  }

  if (customRenderer) {
    return (
      <defaultComponents.code {...props} node={node} className={className}>
        {children}
      </defaultComponents.code>
    );
  }

  const handleFileClick = (event: React.MouseEvent | React.KeyboardEvent) => {
    if (!presentation.fileNavigation || !(event.target instanceof Element)) return;
    const target = event.target.closest<HTMLElement>('[data-openchamber-file-link="true"]');
    const raw = target?.getAttribute('data-openchamber-file-ref');
    if (!raw) return;
    activateMarkdownFile(event, (external) => {
      void openFile(raw, target?.getAttribute('data-openchamber-file-path') ?? undefined, external);
    });
  };
  return (
    <div
      data-code-wrap={wrap ? 'true' : 'false'}
      data-oc-code-source={copySource}
      onClick={handleFileClick}
      onKeyDown={handleFileClick}
    >
      <CodeBlockContainer language={language} isIncomplete={incomplete} dir="ltr">
        <CodeBlockHeader language={suggestion ? t('chat.markdown.suggestion.title') : proposal ? t('markdownRenderer.code.proposal') : language.toLowerCase() || 'text'} />
        {!purpose && (
          <div className="pointer-events-none absolute top-0 end-0 flex items-center">
            <MarkdownCodeActions source={copySource} proposal={proposal} command={command?.button} />
          </div>
        )}
        {proposal && !purpose ? (
          <MarkdownDiff source={suggestion ? suggestionPatch(copySource, suggestionBase.excerpt) : copySource} incomplete={incomplete} />
        ) : <MarkdownCodeBody
          source={copySource}
          language={language}
          incomplete={incomplete}
          plugin={presentation.code}
        />}
        {command?.output}
      </CodeBlockContainer>
    </div>
  );
}

export function MarkdownCodeActions({ source, proposal, command }: {
  source: string;
  proposal: boolean;
  command?: React.ReactNode;
}) {
  const { t } = useI18n();
  const wrap = useUIStore((state) => state.codeBlockLineWrap);
  const { copied, copy } = useMarkdownCopyFeedback();
  const wrapLabel = t(wrap ? 'markdownRenderer.code.actions.disableWrapTitle' : 'markdownRenderer.code.actions.enableWrapTitle');
  const copyLabel = t(copied ? 'markdownRenderer.code.actions.copiedTitle' : 'markdownRenderer.code.actions.copyTitle');
  return (
    <div
      data-streamdown="code-block-actions"
      className="pointer-events-auto flex shrink-0 items-center gap-2 rounded-md border border-sidebar bg-sidebar/80 px-1.5 py-1 supports-[backdrop-filter]:bg-sidebar/70 supports-[backdrop-filter]:backdrop-blur"
    >
      {command}
      {!proposal && <HoverTooltip label={wrapLabel}>
        <Button
          variant="ghost"
          size="xs"
          data-export-ignore
          className={wrap ? PRESSED_CLASS : undefined}
          aria-label={wrapLabel}
          aria-pressed={wrap}
          onClick={() => useUIStore.getState().setCodeBlockLineWrap(!wrap)}
        >
          <Icon name="text-wrap" className="size-3.5" />
        </Button>
      </HoverTooltip>}
      <HoverTooltip label={copyLabel}>
        <Button variant="ghost" size="xs" data-export-ignore aria-label={copyLabel} onClick={() => copy(source)}>
          <Icon name={copied ? 'check' : 'file-copy'} className="size-3.5" />
        </Button>
      </HoverTooltip>
    </div>
  );
}
