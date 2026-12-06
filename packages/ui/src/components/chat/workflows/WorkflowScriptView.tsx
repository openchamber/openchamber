import React from 'react';

import { getMarkdownSyntaxVars } from '@/components/chat/markdown/markdownSyntaxVars';
import { useHighlightedLines } from '@/components/code/useHighlightedLines';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { Icon } from '@/components/icon/Icon';
import { BusyDots } from '@/components/ui/busy-dots';
import { useI18n } from '@/lib/i18n';
import { getCurrentIntlLocale } from '@/lib/i18n/intl';
import type { JsonNode, WorkflowRun, WorkflowRunDetail } from '@/lib/workflows/model';
import { readResult } from '@/lib/workflows/resultModel';
import { CopyValueButton } from './WorkflowResultView';
import { WorkflowStructuredResult } from './WorkflowStructuredResult';

const formatLogTime = (at: number): string => new Intl.DateTimeFormat(getCurrentIntlLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(at);

const ArgValue: React.FC<{ node: JsonNode }> = ({ node }) => {
  const { t } = useI18n();
  if (node.kind === 'scalar' && node.tone === 'boolean') return <span className="text-foreground">{t(node.text === 'true' ? 'workflows.panel.args.yes' : 'workflows.panel.args.no')}</span>;
  if (node.kind === 'scalar') return <span className="whitespace-pre-wrap break-words text-foreground" dir="auto">{node.text}</span>;
  if (node.kind === 'list' && node.items.every((item) => item.kind === 'scalar')) {
    return (
      <span className="flex flex-wrap gap-1">
        {node.items.map((item, index) => <span key={index} className="oc-tile-inset rounded-full px-2 font-mono typography-micro text-foreground" dir="auto">{item.kind === 'scalar' ? item.text : ''}</span>)}
      </span>
    );
  }
  return <WorkflowStructuredResult node={readResult(node)} narrow />;
};

const ScriptLines: React.FC<{ code: string }> = ({ code }) => {
  const { currentTheme } = useThemeSystem();
  const syntaxVars = React.useMemo(() => getMarkdownSyntaxVars(currentTheme), [currentTheme]);
  const source = React.useMemo(() => code.replace(/\r\n?/g, '\n'), [code]);
  const result = useHighlightedLines(source, 'javascript');
  const highlighted = result.status === 'loading' ? result.carriedLines : result.lines;
  const lines = React.useMemo(() => source.split('\n'), [source]);
  return (
    <div dir="ltr" className="oc-surface-code min-w-0 rounded-lg bg-[var(--syntax-background)] py-2.5 typography-code font-mono" style={syntaxVars}>
      {lines.map((text, index) => {
        const html = highlighted?.[index];
        return (
          <div key={index} className="flex w-full min-w-0">
            <span className="w-10 shrink-0 select-none border-e pe-3 me-3 text-end tabular-nums" style={{ color: 'var(--syntax-line-number)', borderColor: 'var(--interactive-border)' }}>{index + 1}</span>
            {html !== undefined
              ? <div className="min-w-0 flex-1 whitespace-pre-wrap break-words pe-3" dangerouslySetInnerHTML={{ __html: html }} />
              : <div className="min-w-0 flex-1 whitespace-pre-wrap break-words pe-3">{text}</div>}
          </div>
        );
      })}
    </div>
  );
};

const SAVED_STATUS = {
  same: null,
  changed: 'workflows.panel.script.changedSince',
  missing: 'workflows.panel.script.missing',
} as const;

export const WorkflowScriptView: React.FC<{ detail: WorkflowRunDetail | null; failed: boolean; liveLogs: WorkflowRun['logs'] | null }> = ({ detail, failed, liveLogs }) => {
  const { t } = useI18n();
  if (!detail) {
    return (
      <p className="px-4 py-6 typography-meta text-muted-foreground">
        {failed ? t('workflows.panel.detail.loadFailed') : <>{t('workflows.panel.agent.loading')}<BusyDots /></>}
      </p>
    );
  }
  const logs = liveLogs ?? detail.logs;
  const tree = detail.argsTree;
  const args = tree?.kind === 'record' ? tree.entries : [];
  const otherArgs = tree && tree.kind !== 'record' && !(tree.kind === 'scalar' && tree.tone === 'null') ? tree : undefined;
  const status = detail.saved ? SAVED_STATUS[detail.saved.status] : null;
  return (
    <div className="flex flex-col gap-3 px-3 py-3">
      <div className="flex min-w-0 items-center gap-1.5">
        <Icon name={detail.saved ? 'file-list-2' : 'code-sslash'} className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 typography-meta text-foreground">{t(detail.saved ? 'workflows.panel.script.savedFile' : 'workflows.panel.script.notSaved')}</span>
        {detail.saved ? <span className="min-w-0 truncate font-mono typography-micro text-muted-foreground" dir="ltr" title={detail.saved.path}>{detail.saved.path}</span> : null}
        <span className="flex-1" />
        <CopyValueButton value={detail.script} label={t('workflows.panel.script.copy')} />
      </div>
      {status ? <p className="-mt-2 typography-micro" style={{ color: 'var(--status-warning)' }}>{t(status)}</p> : null}
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))]">
        <section className="oc-tile min-w-0 rounded-lg px-3 py-2.5">
          <h4 className="mb-1.5 typography-micro font-medium text-muted-foreground">{t('workflows.panel.script.ranWith')}</h4>
          {args.length === 0 && otherArgs === undefined ? <p className="typography-meta text-muted-foreground">{t('workflows.panel.script.noArgs')}</p> : null}
          {args.length > 0 ? (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 typography-meta">
              {args.map(([key, value]) => (
                <React.Fragment key={key}>
                  <dt className="font-mono typography-micro text-muted-foreground" dir="ltr">{key}</dt>
                  <dd className="min-w-0"><ArgValue node={value} /></dd>
                </React.Fragment>
              ))}
            </dl>
          ) : null}
          {otherArgs !== undefined ? <ArgValue node={otherArgs} /> : null}
        </section>
        <section className="oc-tile min-w-0 rounded-lg px-3 py-2.5">
          <h4 className="mb-1.5 flex items-center gap-2 typography-micro font-medium text-muted-foreground">
            {t('workflows.panel.script.log')}
            <span className="ms-auto font-normal tabular-nums" dir="auto">{logs.length}</span>
          </h4>
          {logs.length === 0 ? <p className="typography-meta text-muted-foreground">{t('workflows.panel.log.empty')}</p> : (
            <ol className="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
              {logs.map((line, index) => (
                <li key={`${line.at}-${index}`} className="flex min-w-0 gap-2 typography-micro">
                  <span className="shrink-0 tabular-nums text-muted-foreground" dir="ltr">{formatLogTime(line.at)}</span>
                  <span className="min-w-0 whitespace-pre-wrap break-words text-foreground" dir="auto">{line.message}</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
      <ScriptLines code={detail.script} />
    </div>
  );
};
