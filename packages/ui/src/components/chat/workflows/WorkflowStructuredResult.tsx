import React from 'react';

import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import {
  RESULT_TEXT_FOLD,
  resultTone,
  type ResultColumn,
  type ResultNode,
  type ResultRow,
  type ResultScalar,
  type ResultTally,
  type ResultTone,
} from '@/lib/workflows/resultModel';

const TONE_COLOR = {
  neutral: null,
  success: 'var(--status-success)',
  warning: 'var(--status-warning)',
  error: 'var(--status-error)',
} satisfies Record<ResultTone, string | null>;

const toneStyle = (text: string): React.CSSProperties | undefined => {
  const color = TONE_COLOR[resultTone(text)];
  return color ? { color } : undefined;
};

const ResultBadge: React.FC<{ text: string }> = ({ text }) => (
  <span dir="auto" className="inline-block max-w-full truncate typography-meta text-foreground" style={toneStyle(text)}>
    {text}
  </span>
);

const ScalarText: React.FC<{ node: ResultScalar }> = ({ node }) => (
  <span dir="auto" className={cn('break-words', node.type === 'string' ? 'text-foreground' : 'font-mono text-muted-foreground')}>{node.text}</span>
);

const FoldedText: React.FC<{ text: string; compact?: boolean }> = ({ text, compact }) => {
  const { t } = useI18n();
  const long = text.length > RESULT_TEXT_FOLD;
  const [open, setOpen] = React.useState(false);
  const shown = long && !open ? `${text.slice(0, RESULT_TEXT_FOLD).trimEnd()}…` : text;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <SimpleMarkdownRenderer content={shown} singleTilde={false} className={compact ? 'typography-meta' : 'typography-markdown-body'} enableFileReferences={false} />
      {long ? (
        <button type="button" onClick={() => setOpen(!open)} className="self-start typography-micro text-muted-foreground hover:text-foreground">
          {t(open ? 'workflows.panel.result.showLess' : 'workflows.panel.result.showAll')}
        </button>
      ) : null}
    </div>
  );
};

const Cell: React.FC<{ column: ResultColumn; value: ResultScalar | null }> = ({ column, value }) => {
  if (!value) return column.badges ? null : <span className="text-muted-foreground">—</span>;
  if (column.badges) return <ResultBadge text={value.text} />;
  return <ScalarText node={value} />;
};

const Tallies: React.FC<{ tallies: ResultTally[] }> = ({ tallies }) => {
  const groups = new Map<string, ResultTally[]>();
  for (const tally of tallies) groups.set(tally.key, [...(groups.get(tally.key) ?? []), tally]);
  return (
    <dl className="mb-2 flex flex-col gap-1 typography-micro">
      {[...groups].map(([key, group]) => (
        <div key={key} className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <dt className="text-muted-foreground" dir="auto">{key}</dt>
          {group.map((tally) => (
            <dd key={tally.value} className="flex items-baseline gap-1" dir="auto">
              <span className="text-foreground">{tally.value}</span>
              <span className="tabular-nums text-muted-foreground">{tally.count}</span>
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
};

const TableRows: React.FC<{ columns: ResultColumn[]; rows: ResultRow[] }> = ({ columns, rows }) => {
  const { t } = useI18n();
  const [open, setOpen] = React.useState<ReadonlySet<number>>(() => new Set());
  const toggle = (index: number) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    return next;
  });
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="w-full border-collapse typography-meta">
        <thead>
          <tr className="border-b border-edge">
            {columns.map((column, index) => (
              <th key={column.key} className={cn('px-2 py-1.5 text-start typography-micro font-medium text-muted-foreground', index === 0 ? 'ps-6' : column.numeric && 'text-end')}><span dir="auto">{column.key}</span></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const expanded = open.has(index);
            return (
              <React.Fragment key={index}>
                <tr
                  className={cn('border-b border-edge-muted align-top', row.detail && 'cursor-pointer hover:bg-interactive-hover/40')}
                  onClick={row.detail ? () => toggle(index) : undefined}
                >
                  {columns.map((column, columnIndex) => (
                    <td key={column.key} className={cn('px-2 py-1.5', column.numeric && 'tabular-nums', column.numeric && columnIndex > 0 && 'text-end')}>
                      {columnIndex === 0 ? (
                        <span className="flex min-w-0 items-start gap-1">
                          {row.detail ? (
                            <button
                              type="button"
                              aria-expanded={expanded}
                              aria-label={t('workflows.panel.result.details')}
                              onClick={(event) => {
                                event.stopPropagation();
                                toggle(index);
                              }}
                              className="mt-0.5 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
                            >
                              <Icon name="arrow-right-s" className={cn('size-3.5 transition-transform', expanded && 'rotate-90 rtl:-rotate-90')} />
                            </button>
                          ) : <span className="w-3.5 shrink-0" />}
                          <Cell column={column} value={row.cells[column.key] ?? null} />
                        </span>
                      ) : <Cell column={column} value={row.cells[column.key] ?? null} />}
                    </td>
                  ))}
                </tr>
                {expanded && row.detail ? (
                  <tr className="border-b border-edge-muted">
                    <td colSpan={columns.length} className="oc-tile px-3 py-2.5 ps-6"><div className="w-0 min-w-full"><ResultTree node={row.detail} compact /></div></td>
                  </tr>
                ) : null}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

const TableCards: React.FC<{ columns: ResultColumn[]; rows: ResultRow[] }> = ({ columns, rows }) => {
  const { t } = useI18n();
  const [open, setOpen] = React.useState<ReadonlySet<number>>(() => new Set());
  const [lead, ...rest] = columns;
  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((row, index) => {
        const expanded = open.has(index);
        const facts = rest.flatMap((column) => {
          const value = row.cells[column.key];
          return value ? [[column, value] as const] : [];
        });
        const toggle = () => setOpen((current) => {
          const next = new Set(current);
          if (next.has(index)) next.delete(index);
          else next.add(index);
          return next;
        });
        return (
          <div key={index} className="oc-tile flex min-w-0 flex-col gap-1 rounded-lg px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              {row.detail ? (
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={expanded}
                  aria-label={t('workflows.panel.result.details')}
                  className="-ms-1 shrink-0 rounded-sm text-muted-foreground hover:text-foreground"
                >
                  <Icon name="arrow-right-s" className={cn('size-3.5 transition-transform', expanded && 'rotate-90 rtl:-rotate-90')} />
                </button>
              ) : null}
              {lead ? <span className="min-w-0 flex-1 truncate typography-meta font-medium"><Cell column={lead} value={row.cells[lead.key] ?? null} /></span> : null}
            </div>
            {facts.length > 0 ? (
              <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 typography-micro">
                {facts.map(([column, value]) => (
                  <React.Fragment key={column.key}>
                    <dt className="text-muted-foreground" dir="auto">{column.key}</dt>
                    <dd className="min-w-0 truncate" dir="auto" title={value.text}>
                      <span className={value.type === 'string' ? 'text-foreground' : 'font-mono text-muted-foreground'} style={column.badges ? toneStyle(value.text) : undefined}>{value.text}</span>
                    </dd>
                  </React.Fragment>
                ))}
              </dl>
            ) : null}
            {expanded && row.detail ? <div className="oc-tile-inset mt-1 rounded-md px-2.5 py-2"><ResultTree node={row.detail} compact /></div> : null}
          </div>
        );
      })}
    </div>
  );
};

const NarrowContext = React.createContext(false);

const ResultTree: React.FC<{ node: ResultNode; compact?: boolean; path?: readonly string[] }> = ({ node, compact, path = [] }) => {
  const narrow = React.useContext(NarrowContext);
  switch (node.kind) {
    case 'text':
      return <FoldedText text={node.text} compact={compact} />;
    case 'scalar':
      return <span className="typography-meta"><ScalarText node={node} /></span>;
    case 'empty':
      return <span className="text-muted-foreground">—</span>;
    case 'list':
      return node.items.every((item) => item.kind === 'scalar' || item.kind === 'text') ? (
        <ul className="flex list-disc flex-col gap-0.5 ps-4 typography-meta">
          {node.items.map((item, index) => <li key={index}><ResultTree node={item} compact /></li>)}
        </ul>
      ) : (
        <div className="flex flex-col gap-1.5">
          {node.items.map((item, index) => <div key={index} className="oc-tile rounded-lg px-3 py-2"><ResultTree node={item} compact /></div>)}
        </div>
      );
    case 'table':
      return (
        <div className="min-w-0">
          {node.tallies.length > 0 && !compact ? <Tallies tallies={node.tallies} /> : null}
          {narrow ? <TableCards columns={node.columns} rows={node.rows} /> : <TableRows columns={node.columns} rows={node.rows} />}
        </div>
      );
    case 'record':
      return (
        <div className="flex min-w-0 flex-col gap-3">
          {node.facts.length > 0 ? (
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 typography-meta">
              {node.facts.map(([key, value]) => (
                <React.Fragment key={key}>
                  <dt className="typography-micro text-muted-foreground" dir="auto">{key}</dt>
                  <dd className="min-w-0"><ScalarText node={value} /></dd>
                </React.Fragment>
              ))}
            </dl>
          ) : null}
          {node.sections.map(([key, value]) => {
            const count = value.kind === 'table' ? value.rows.length : value.kind === 'list' ? value.items.length : null;
            const grouping = value.kind === 'record' && value.sections.length > 0;
            const top = path.length === 0 && !compact;
            return (
              <section key={key} className={cn('flex min-w-0 flex-col', top && grouping ? 'gap-3 border-t border-edge-muted pt-3 first:border-t-0 first:pt-0' : 'gap-1')}>
                <h4 className={cn('flex min-w-0 items-baseline gap-1.5', top && grouping ? 'typography-ui-label font-semibold text-foreground' : 'typography-micro font-medium text-muted-foreground')} dir="auto">
                  {path.length > 0 && !compact ? <span className="font-normal text-muted-foreground/70">{`${path.join(' / ')} /`}</span> : null}
                  <span className={cn(!(top && grouping) && 'text-foreground')}>{key}</span>
                  {count !== null ? <span className="font-normal tabular-nums text-muted-foreground">{`· ${count}`}</span> : null}
                </h4>
                <ResultTree node={value} compact={compact} path={grouping || path.length > 0 ? [...path, key] : path} />
              </section>
            );
          })}
        </div>
      );
  }
};

export const WorkflowStructuredResult: React.FC<{ node: ResultNode; narrow: boolean }> = ({ node, narrow }) => (
  <NarrowContext.Provider value={narrow}>
    <ResultTree node={node} />
  </NarrowContext.Provider>
);
