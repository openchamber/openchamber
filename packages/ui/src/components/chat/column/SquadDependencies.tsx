import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { SquadRow } from '@/hooks/usePoolDetails';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { squadGraph } from './squadGraph';
import { squadTaskTitle } from './squadLabels';
import { squadStatusText } from './squadStatus';
import { SquadStatusIcon } from './SquadStatusIcon';

type StatusLabel = (state: string) => string;

function Connector({ from, to }: { from: number; to: number }) {
  return <svg aria-hidden width="100%" height="32" className="block text-muted-foreground" stroke="currentColor" strokeWidth="1.5" fill="none">
    <svg width="100%" height="32" viewBox="0 0 100 32" preserveAspectRatio="none">
      {from === 2 ? <path d="M25 0 V8 Q25 12 27 12 H73 Q75 12 75 8 V0" vectorEffect="non-scaling-stroke" /> : null}
      {to === 2 ? <path d="M25 30 V24 Q25 20 27 20 H73 Q75 20 75 24 V30" vectorEffect="non-scaling-stroke" /> : null}
    </svg>
    <line x1="50%" x2="50%" y1={from === 2 ? 12 : 0} y2={to === 2 ? 20 : 30} />
    {(to === 2 ? ['25%', '75%'] : ['50%']).map(x => <g key={x}>
      <svg x={x} y="25" width="10" height="7" overflow="visible">
        <path d="M-4 0 L0 5 L4 0" strokeLinejoin="round" />
      </svg>
    </g>)}
  </svg>;
}

export function SquadDependencies({ tasks, select, status }: {
  tasks: SquadRow[]; select: (key: string) => void; status: StatusLabel;
}) {
  const { t } = useI18n();
  const nodes = new Map(tasks.map(task => [task.key, { task, title: squadTaskTitle(task, tasks, t) }]));
  const label = (key: string) => nodes.get(key)?.title ?? key;
  const { parents, flows } = squadGraph(tasks);
  if (!tasks.length) return <p className="px-2 text-muted-foreground">{t('lead.squad.noTasks')}</p>;
  const settled = (levels: string[][]) => levels.flat().every((key) => nodes.get(key)?.task.state === 'done');
  const ordered = [...flows].sort((a, b) => Number(settled(a)) - Number(settled(b)));
  return <div className="grid items-start gap-6 px-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
    {ordered.map(levels => <ol key={JSON.stringify(levels)} className={levels.some((level) => level.length > 1) ? 'col-span-full mx-auto w-full max-w-2xl' : 'w-full'}>
      {levels.map((level, index) => <li key={index}>
        {index > 0 ? <Connector from={levels[index - 1].length} to={level.length} /> : null}
        <div style={level.length > 2 ? { gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,8rem),1fr))' } : undefined}
          className={cn('grid gap-2', level.length === 1 && 'mx-auto max-w-72',
          level.length === 2 && 'grid-cols-2',
          level.length > 2 && levels.length > 1 && 'rounded-xl border border-[var(--interactive-border)] p-2')}>
          {level.map(key => {
            const inputs = parents.get(key);
            const node = nodes.get(key);
            if (!node) return <bdi key={key} className="rounded-lg border border-dashed border-[var(--interactive-border)] p-2 text-center text-muted-foreground">{key}</bdi>;
            const hint = squadStatusText(node.task, t, status);
            return <Tooltip key={key}>
              <TooltipTrigger asChild>
                <button type="button" data-squad-node={key} onClick={() => select(key)}
                  className="oc-tile grid min-h-11 min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-1.5 rounded-lg px-2 py-2 pe-7 forced-colors:border text-center font-medium hover:bg-interactive-hover focus-visible:bg-interactive-hover">
                  <SquadStatusIcon task={node.task} />
                  <bdi className="[overflow-wrap:anywhere]">{node.title}</bdi>
                  <span className="sr-only">. {hint}</span>
                  {inputs?.length ? <span className="sr-only">. {t('lead.poolDependencies')}: {inputs.map(label).join(', ')}</span> : null}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">{hint}</TooltipContent>
            </Tooltip>;
          })}
        </div>
      </li>)}
    </ol>)}
  </div>;
}
