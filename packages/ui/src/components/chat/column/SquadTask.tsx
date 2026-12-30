import React from 'react';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useSquadArtifact, type SquadRow, type SquadDetail } from '@/hooks/usePoolDetails';
import { usePageValue } from '@/hooks/useLeadPages';
import { useI18n } from '@/lib/i18n';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { useConfigStore } from '@/stores/useConfigStore';
import { LeadDisclosure } from './LeadSection';
import { formatTelemetryDuration, formatTelemetryTokens } from '../work-status/telemetry';
import { squadOutcome, squadTaskTitle, storedPoolId, squadTitle, type Squad } from './squadLabels';
import { squadStatusText } from './squadStatus';
import { SquadStatusIcon } from './SquadStatusIcon';
import { useLeadDate } from './useLeadDate';

type Props = {
  task: SquadRow;
  details: SquadDetail;
  tasks: SquadRow[];
  pools: Squad[];
  open: (sessionId: string, messageId?: string, machineId?: string) => void;
  select: (key: string, poolId?: string) => void;
  directory: string;
  status: (state: string) => string;
};
type Scope = Pick<Props, 'details' | 'directory'>;
type Artifact = NonNullable<SquadDetail['artifacts']>[number];
type Report = Pick<SquadDetail, 'summary' | 'findings' | 'evidence' | 'artifacts'>;
const RELATED_SHOWN = 4;
const caption = 'typography-micro text-muted-foreground';
const heading = 'pb-1 typography-meta font-medium text-[var(--oc-text-intermediate)]';
const row = 'flex min-h-8 w-full items-start gap-1.5 rounded-md py-1.5 text-start hover:bg-interactive-hover focus-visible:bg-interactive-hover pointer-coarse:min-h-11';

function Prose({ children, lead }: { children: string; lead?: boolean }) {
  return <div dir="auto" className="oc-ui-start-align">
    <SimpleMarkdownRenderer content={children} enableFileReferences={false} variant={lead ? 'assistant' : 'tool'}
      className="text-foreground [&_p]:my-0 [&_p+p]:mt-2 [&_p]:leading-relaxed" />
  </div>;
}

function Proof({ details, directory, artifact }: Scope & { artifact: Artifact }) {
  const { t } = useI18n();
  const { name } = artifact;
  const { preview, failed, onError, retry } = useSquadArtifact(details, directory, artifact);
  if (failed) return <div role="status" className="flex flex-wrap items-center gap-2 text-muted-foreground">
    {t('lead.squad.artifactError')}
    <Button variant="outline" size="sm" onClick={retry}>
      {t('contextPanel.preview.actions.retry')}
    </Button>
  </div>;
  if (!preview) return <Spinner className="my-2 size-4" />;
  return <div className="space-y-1">
    {preview.image ? <img className="max-w-full rounded-md" src={preview.image} alt={artifact.label || name} onError={onError} /> : null}
    {preview.text !== undefined ? <pre dir="ltr" className="oc-tile max-h-80 overflow-auto rounded-md p-2 whitespace-pre-wrap typography-micro">{preview.text}</pre> : null}
    <Button asChild variant="outline" size="sm">
      <a href={preview.download} download={name}>{t('sidebarFilesTree.menu.download')}</a>
    </Button>
  </div>;
}

function ProofGroup({ files, ...scope }: Scope & { files: Artifact[] }) {
  const { t } = useI18n();
  const first = files[0];
  const stage = (file: Artifact) => file.kind === 'before' ? t('lead.squad.before') : file.kind === 'after' ? t('lead.squad.after') : '';
  return <LeadDisclosure id={`file:${first.id}`} title={<bdi>{first.label || first.name}</bdi>}
    detail={files.map(stage).filter(Boolean).join(' · ')}>
    <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
      {files.map(file => <div key={file.id}>
        <div className={caption}>
          {stage(file) ? `${stage(file)} · ` : null}
          {files.length > 1 && file.label && file.label !== file.name ? <><bdi>{file.label}</bdi> · </> : null}
          <bdi dir="ltr">{file.name}</bdi>
        </div>
        <Proof artifact={file} {...scope} />
      </div>)}
    </div>
  </LeadDisclosure>;
}

function reportFiles(artifacts: Artifact[] = []) {
  const groups = new Map<string, Artifact[]>();
  for (const file of artifacts) {
    const key = file.pair && (file.kind === 'before' || file.kind === 'after') ? `pair:${file.pair}` : file.id;
    const files = groups.get(key) ?? [];
    if (file.kind === 'before') files.unshift(file);
    else files.push(file);
    groups.set(key, files);
  }
  return Array.from(groups.values());
}

function TaskReport({ report, id, ...scope }: Scope & { report: Report; id: string }) {
  const { t, locale } = useI18n();
  const { summary, findings, evidence, artifacts } = report;
  const files = reportFiles(artifacts);
  return <>
    {summary ? <Prose lead={id === 'result'}>{summary}</Prose> : null}
    {findings?.length ? <section>
      <h4 className={heading}>{t('lead.squad.findings')}</h4>
      {findings.map((finding) => <LeadDisclosure key={finding.id} strong id={`${id}:finding:${finding.id}`} title={<bdi>{finding.title}</bdi>}>
        <Prose>{finding.detail}</Prose>
      </LeadDisclosure>)}
    </section> : null}
    {evidence?.length || files.length ? <div>
      {evidence?.length ? <LeadDisclosure id={`${id}:evidence`} title={`${t('lead.squad.evidence')} · ${evidence.length.toLocaleString(locale)}`}>
        <ul className="list-disc space-y-1.5 ps-4 marker:text-muted-foreground">
          {evidence.map((line, index) => <li key={index}><Prose>{line}</Prose></li>)}
        </ul>
      </LeadDisclosure> : null}
      {files.map((group) => <ProofGroup key={JSON.stringify(group.map((file) => file.id))} files={group} {...scope} />)}
    </div> : null}
  </>;
}

type Entry = NonNullable<SquadDetail['history']>[number];

function attemptReport({ report, artifacts }: Entry): Report {
  return { ...report, artifacts: report?.artifacts ?? artifacts };
}

const repeats = (report: Report, shown: Report) => (['summary', 'findings', 'evidence', 'artifacts'] as const)
  .every((field) => !report[field]?.length || JSON.stringify(report[field]) === JSON.stringify(shown[field]));

const withReport = (details: SquadDetail, entry: Entry | undefined): SquadDetail => {
  if (!entry) return details;
  const { summary, findings, evidence, artifacts } = attemptReport(entry);
  return { ...details, summary: details.summary || summary, findings: details.findings?.length ? details.findings : findings,
    evidence: details.evidence?.length ? details.evidence : evidence, artifacts: details.artifacts?.length ? details.artifacts : artifacts };
};

function taskAttempts({ history, intervals }: SquadDetail) {
  const attempts = new Map<number, Entry>();
  for (const entry of history ?? []) attempts.set(entry.attempt, entry);
  for (const entry of intervals ?? []) attempts.set(entry.attempt, { ...attempts.get(entry.attempt), ...entry });
  return Array.from(attempts.values()).sort((a, b) => a.attempt - b.attempt);
}

function useMetrics() {
  const { t, locale } = useI18n();
  return (entries: Pick<Entry, 'startedAt' | 'finishedAt' | 'spent'>[]) => {
    const worked = entries.reduce((sum, { startedAt, finishedAt }) => sum + (startedAt !== undefined && finishedAt !== undefined ? finishedAt - startedAt : 0), 0);
    const spent = entries.flatMap((entry) => entry.spent ?? []);
    const tokens = spent.reduce((sum, item) => sum + item.tokens, 0);
    const cost = spent.reduce((sum, item) => sum + item.cost, 0);
    const mark = spent.some(({ missing }) => missing) ? '*' : '';
    return [
      worked ? formatTelemetryDuration(worked) : '',
      cost ? cost.toLocaleString(locale, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 4 }) + mark : '',
      tokens ? `${formatTelemetryTokens(tokens)} ${t('chat.workStatus.telemetry.tokens')}${mark}` : '',
    ].filter(Boolean);
  };
}

function useModelName(model?: string) {
  const slash = model?.indexOf('/') ?? -1;
  const providerId = slash < 0 ? undefined : model?.slice(0, slash);
  const provider = useConfigStore((state) => state.providers.find((item) => item.id === providerId));
  return getProviderModelDisplayName(provider, model?.slice(slash + 1).split('#')[0]);
}

function OpenSession({ sessionId, machineId, open }: Pick<Props, 'open'> & Pick<SquadRow, 'sessionId' | 'machineId'>) {
  const { t } = useI18n();
  if (!sessionId) return null;
  return <Button size="xs" variant="outline" className="shrink-0 pointer-coarse:min-h-9" onClick={() => open(sessionId, undefined, machineId)}>
    {t('lead.squad.openSession')}
  </Button>;
}

function Updates({ updates, id, ...scope }: Scope & { updates: NonNullable<SquadDetail['updates']>; id: string }) {
  const { t, locale } = useI18n();
  return <LeadDisclosure id={`progress:${id}`} title={`${t('workflows.panel.view.progress')} · ${updates.length.toLocaleString(locale)}`}>
    <ol>
      {updates.map((update, index) => <li key={index} className="relative space-y-1 ps-4 pb-3 last:pb-0">
        {index + 1 < updates.length ? <span aria-hidden="true" className="absolute start-[0.1875rem] top-2.5 -bottom-2 w-px bg-[var(--interactive-border)]" /> : null}
        <span aria-hidden="true" className="absolute start-0 top-[0.4375rem] size-1.5 rounded-full bg-muted-foreground" />
        <TaskReport report={update} id={`progress:${id}:${index}`} {...scope} />
        {update.waitingFor && update.waitingFor !== update.summary ? <Prose>{update.waitingFor}</Prose> : null}
      </li>)}
    </ol>
  </LeadDisclosure>;
}

function Attempt({ entry, updates, last, details, directory, open, status }: Scope & Pick<Props, 'open' | 'status'> & { entry: Entry; updates: SquadDetail['updates']; last: boolean }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const metrics = useMetrics();
  const model = useModelName(entry.model);
  const { attempt, startedAt, finishedAt, phase, reason } = entry;
  const report = attemptReport(entry);
  const outcome = entry.outcome ?? entry.report?.outcome;
  const facts = [startedAt === undefined ? '' : date(startedAt), ...metrics([entry]), model].filter(Boolean).join(' · ');
  const title = [t('lead.squad.attempt', { number: attempt }), phase, outcome ? squadOutcome(outcome, t) : finishedAt === undefined ? status('running') : ''].filter(Boolean).join(' · ');
  return <LeadDisclosure strong id={`attempt:${attempt}`} title={<bdi>{title}</bdi>} detail={<bdi className="tabular-nums">{facts}</bdi>}>
    <div className="space-y-3">
      {reason ? <Prose>{reason}</Prose> : null}
      {last && repeats(report, details) ? null : <TaskReport report={report} id={`attempt:${attempt}`} details={details} directory={directory} />}
      {updates?.length ? <Updates updates={updates} id={String(attempt)} details={details} directory={directory} /> : null}
      {last ? null : <OpenSession sessionId={entry.sessionId} machineId={entry.machineId} open={open} />}
    </div>
  </LeadDisclosure>;
}

type Related = { id: string; label: string; title: string; note?: string; task?: SquadRow; open: () => void; followUp?: string };

function useRelated({ details, tasks, pools, select }: Pick<Props, 'details' | 'tasks' | 'pools' | 'select'>): Related[] {
  const { t } = useI18n();
  const { poolId, key, verifies, followUp, dependsOn, history } = details;
  const link = (label: string, id: string, target = poolId): Related => {
    const task = target === poolId ? tasks.find((candidate) => candidate.key === id) : undefined;
    const source = pools.find((pool) => pool.poolId === target);
    return { id: `${label}:${target}:${id}`, label, task, open: () => select(id, target),
      title: task ? squadTaskTitle(task, tasks, t) : source ? squadTitle(source, pools, t) : t('lead.poolUnavailable') };
  };
  const finding = (source: SquadRow['followUp']) => {
    const attempt = history?.find((entry) => entry.attempt === source?.attempt);
    return (attempt?.report?.findings ?? details.findings)?.find((value) => value.id === source?.findingId)?.title;
  };
  const here = (source: SquadRow['followUp']) => source && storedPoolId(source.squadId) === poolId && source.key === key;
  return [
    ...(verifies ? [link(t('lead.squad.author'), verifies)] : []),
    ...(followUp ? [link(t('lead.squad.origin'), followUp.key, storedPoolId(followUp.squadId))] : []),
    ...tasks.filter((task) => task.verifies === key).map((task) => link(t('lead.squad.verification'), task.key)),
    ...tasks.filter((task) => here(task.followUp)).map((task) => ({ ...link(t('lead.squad.followups'), task.key), note: finding(task.followUp), followUp: task.key })),
    ...pools.filter((pool) => pool.poolId !== poolId).flatMap((pool) => (pool.followUps ?? []).filter((item) => here(item.followUp))
      .map((item) => ({ ...link(t('lead.squad.followups'), item.key, pool.poolId), title: item.title || squadTitle(pool, pools, t), note: finding(item.followUp), followUp: item.key }))),
    ...dependsOn.filter((id) => id !== verifies).map((id) => link(t('lead.squad.dependencies'), id)),
  ];
}

function RelatedTasks({ items, status }: { items: Related[]; status: Props['status'] }) {
  const { t } = useI18n();
  const [limit, setLimit] = usePageValue('related', RELATED_SHOWN);
  if (!items.length) return null;
  const settled = ({ task }: Related) => task?.state === 'done' && task.outcome !== 'fail';
  const ordered = [...items].sort((a, b) => Number(settled(a)) - Number(settled(b)));
  return <section>
    <h4 className={heading}>{t('lead.squad.related')}</h4>
    {ordered.slice(0, limit).map(({ id, label, title, note, task, open, followUp }) => <button key={id} type="button" className={row} data-squad-followup={followUp} onClick={open}>
      {task ? <SquadStatusIcon task={task} className="mt-0.5 size-4" /> : <Icon name="group" aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <span className="min-w-0 flex-1">
        <bdi className="oc-ui-start-align block">{title}</bdi>
        <span className={`block ${caption}`}>{[label, task ? squadStatusText(task, t, status) : '', note].filter(Boolean).join(' · ')}</span>
      </span>
      <Icon name="arrow-right-s" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    </button>)}
    {items.length > limit ? <Button variant="ghost" size="sm" className="ms-3 pointer-coarse:min-h-9" onClick={() => setLimit(items.length)}>
      {t('inlineComment.actions.showMore')}
    </Button> : null}
  </section>;
}

function Header({ task, details, tasks, attempts, open, status }: Pick<Props, 'task' | 'details' | 'tasks' | 'open' | 'status'> & { attempts: Entry[] }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const metrics = useMetrics();
  const last = attempts.at(-1);
  const model = useModelName(last?.model ?? task.model);
  const at = task.finishedAt ?? last?.finishedAt ?? task.startedAt ?? last?.startedAt;
  const total = metrics(attempts.length ? attempts : [{ startedAt: task.startedAt, finishedAt: task.finishedAt, spent: details.spent }]);
  const facts = [...total, model, at === undefined ? '' : date(at)].filter(Boolean).join(' · ');
  const session = last?.sessionId ? last : task;
  return <header className="space-y-1.5">
    <h3 dir="auto" className="oc-ui-start-align typography-ui-label font-semibold">{squadTaskTitle(task, tasks, t)}</h3>
    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-56">
        <p className="flex items-center gap-1.5"><SquadStatusIcon task={task} className="size-4" />{squadStatusText(task, t, status)}</p>
        {facts ? <p className={`mt-0.5 tabular-nums ${caption}`}><bdi>{facts}</bdi></p> : null}
      </div>
      <OpenSession sessionId={session.sessionId} machineId={session.machineId} open={open} />
    </div>
  </header>;
}

function Instructions({ details, open }: Pick<Props, 'details'> & { open: boolean }) {
  const { t } = useI18n();
  return <LeadDisclosure id="instructions" open={open} title={t('lead.squad.instructions')}>
    <Prose>{details.brief}</Prose>
    {details.phases?.map((phase) => <section key={phase.name}>
      <h5 dir="auto" className="oc-ui-start-align font-medium">{phase.name}</h5>
      <Prose>{phase.brief}</Prose>
      {phase.resources.length ? <p className={caption}>{t('lead.poolResources')} · <bdi>{phase.resources.join(', ')}</bdi></p> : null}
    </section>)}
    {details.acceptance ? <section>
      <h5 className={heading}>{t('lead.squad.acceptance')}</h5>
      <Prose>{details.acceptance}</Prose>
    </section> : null}
  </LeadDisclosure>;
}

function Technical({ task, details, last }: Pick<Props, 'task' | 'details'> & { last?: Entry }) {
  const { t } = useI18n();
  const { worker, model, machine, sessionId } = last ?? task;
  const facts = [
    [t('lead.role'), task.role], ['', worker], ['', model], ['', machine], ['', sessionId],
    [t('lead.poolResources'), details.resources.join(', ')],
  ].filter(([, value]) => value);
  return <LeadDisclosure id="worker:task" title={t('workflows.panel.result.details')}>
    <div className={caption}>
      {facts.map(([label, value]) => <div key={`${label}:${value}`}>{label ? `${label}: ` : ''}<bdi>{value}</bdi></div>)}
    </div>
  </LeadDisclosure>;
}

function Decisions({ details }: Pick<Props, 'details'>) {
  const { t, locale } = useI18n();
  const date = useLeadDate();
  const { decisions = [], sessionId } = details;
  if (!decisions.length) return null;
  return <LeadDisclosure id="decisions" title={`${t('lead.decisions')} · ${decisions.length.toLocaleString(locale)}`}>
    {decisions.map(({ action, attempt, by, at, reason }, index) => <article key={index}>
      <div className={caption}>
        {action === 'squad.accept' ? t('lead.squad.accepted') : action === 'squad.rework' ? t('lead.squad.returned') : <bdi>{action}</bdi>}
        {' · '}{t('lead.squad.attempt', { number: attempt })} · {by === sessionId ? t('sessions.sidebar.session.leadMark') : <bdi>{by}</bdi>} · <bdi>{date(at)}</bdi>
      </div>
      <Prose>{reason}</Prose>
    </article>)}
  </LeadDisclosure>;
}

export function SquadTask({ task, details, tasks, pools, open, select, directory, status }: Props) {
  const { t } = useI18n();
  const { poolId, key, question, answer, reason } = details;
  const attempts = taskAttempts(details);
  const last = attempts.at(-1);
  const updatesOf = (entry: Entry) => entry.updates ?? (entry === last && entry.finishedAt === undefined ? details.updates : undefined);
  const only = attempts.length === 1 ? last : undefined;
  const onlyUpdates = only && updatesOf(only);
  const related = <RelatedTasks items={useRelated({ details, tasks, pools, select })} status={status} />;
  const queued = task.state === 'queued';
  const asked = task.state === 'blocked' || answer ? question : undefined;
  const reported = withReport(details, only);
  const result = reported.summary && asked?.includes(reported.summary) ? { ...reported, summary: undefined } : reported;
  const notes = [reason, only?.reason].filter((text, index, all) => text && text !== question && text !== answer && text !== reported.summary && all.indexOf(text) === index);
  const scope = { details, directory };
  return <div key={JSON.stringify([directory, details.sessionId, poolId, key])}
    className="min-w-0 space-y-4 px-2 typography-meta text-foreground [overflow-wrap:anywhere]">
    <Header task={task} details={details} tasks={tasks} attempts={attempts} open={open} status={status} />
    {asked ? <section className="oc-tile space-y-2 rounded-[0.65rem] px-3 py-2.5">
      <Prose lead>{asked}</Prose>
      {answer ? <><h4 className={caption}>{t('lead.squad.answer')}</h4><Prose>{answer}</Prose></> : null}
    </section> : answer ? <Prose>{answer}</Prose> : null}
    {notes.map((text) => text ? <Prose key={text}>{text}</Prose> : null)}
    {queued ? related : null}
    <TaskReport report={result} id="result" {...scope} />
    {queued ? null : related}
    {attempts.length > 1 ? <section>
      <h4 className={heading}>{t('lead.squad.attempts')}</h4>
      {attempts.map((entry) => <Attempt key={entry.attempt} entry={entry} updates={updatesOf(entry)} last={entry === last} {...scope} open={open} status={status} />)}
    </section> : null}
    <div>
      {only && onlyUpdates?.length ? <Updates updates={onlyUpdates} id={String(only.attempt)} {...scope} /> : null}
      <Decisions details={details} />
      <Instructions details={details} open={queued || task.state === 'running'} />
      <Technical task={task} details={details} last={last} />
    </div>
  </div>;
}
