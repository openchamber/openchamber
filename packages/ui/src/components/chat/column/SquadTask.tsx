import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useSquadArtifact, type SquadRow, type SquadDetail } from '@/hooks/usePoolDetails';
import { useI18n } from '@/lib/i18n';
import { getProviderModelDisplayName } from '@/lib/modelDisplay';
import { useConfigStore } from '@/stores/useConfigStore';
import { LeadDisclosure } from './LeadSection';
import { formatTelemetryDuration, formatTelemetryTokens } from '../work-status/telemetry';
import { squadOutcome, squadTaskTitle, storedPoolId, squadTitle, type Squad } from './squadLabels';
import { useLeadDate } from './useLeadDate';

type Props = {
  task: SquadRow;
  details: SquadDetail;
  tasks: SquadRow[];
  pools: Squad[];
  open: (sessionId: string, messageId?: string, machineId?: string) => void;
  select: (key: string, poolId?: string) => void;
  directory: string;
};
type Scope = Pick<Props, 'details' | 'directory'>;
type Artifact = NonNullable<SquadDetail['artifacts']>[number];
type Report = Pick<SquadDetail, 'summary' | 'findings' | 'evidence' | 'artifacts'>;
const caption = 'typography-micro text-muted-foreground';
const prose = 'oc-ui-start-align whitespace-pre-wrap';
const row = 'flex min-h-8 w-full items-center gap-1.5 rounded-md text-start hover:bg-interactive-hover focus-visible:bg-interactive-hover pointer-coarse:min-h-11';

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

function TaskReport({ report, progress, ...scope }: Scope & { report: Report; progress?: boolean }) {
  const { t } = useI18n();
  const groups = new Map<string, Artifact[]>();
  for (const file of report.artifacts ?? []) {
    const key = file.pair && (file.kind === 'before' || file.kind === 'after') ? `pair:${file.pair}` : file.id;
    const files = groups.get(key) ?? [];
    if (file.kind === 'before') files.unshift(file);
    else files.push(file);
    groups.set(key, files);
  }
  return <>
    {report.summary ? <section>
      {!progress ? <h4 className={caption}>{t('lead.squad.result')}</h4> : null}
      <p dir="auto" className={prose}>{report.summary}</p>
    </section> : null}
    {report.findings?.length ? <section className="space-y-1">
      <h4 className={caption}>{t('lead.squad.findings')}</h4>
      {report.findings.map(finding => <div key={finding.id}>
        <h5 dir="auto" className="oc-ui-start-align font-medium">{finding.title}</h5>
        <p dir="auto" className={prose}>{finding.detail}</p>
      </div>)}
    </section> : null}
    {report.evidence?.length || groups.size ? <section>
      <h4 className={caption}>{t('lead.squad.evidence')}</h4>
      {report.evidence?.length ? <ul className="list-disc space-y-1 ps-4 whitespace-pre-wrap">
        {report.evidence.map((line, index) => <li key={index}><bdi>{line}</bdi></li>)}
      </ul> : null}
      {Array.from(groups.values(), files => <ProofGroup key={JSON.stringify(files.map(file => file.id))} files={files} {...scope} />)}
    </section> : null}
  </>;
}

function Worker({ info, role, open, attempt }: Pick<Props, 'open'> & {
  info: Pick<SquadRow, 'worker' | 'model' | 'machine' | 'machineId' | 'sessionId'>; role: string; attempt?: number;
}) {
  const { t } = useI18n();
  const { worker, model, machine, machineId, sessionId } = info;
  const slash = model?.indexOf('/') ?? -1;
  const providerId = slash < 0 ? undefined : model?.slice(0, slash);
  const provider = useConfigStore(state => state.providers.find(item => item.id === providerId));
  const label = getProviderModelDisplayName(provider, model?.slice(slash + 1).split('#')[0]);
  return <div className="flex items-start gap-1">
    <div className="min-w-0 flex-1">
      <LeadDisclosure id={`worker:${attempt ?? 'task'}`} title={<bdi className="block truncate typography-micro">{label || worker || role}</bdi>}>
        <div className={caption}>
          <div>{t('lead.role')}: <bdi>{role}</bdi></div>
          {[worker, model, machine, machineId, sessionId].map((value, index) => value ? <bdi className="block" key={index}>{value}</bdi> : null)}
        </div>
      </LeadDisclosure>
    </div>
    {sessionId ? <Button size="xs" variant="link" className="min-h-8 shrink-0 typography-micro text-muted-foreground hover:text-foreground pointer-coarse:min-h-11"
      onClick={() => open(sessionId, undefined, machineId)}>{t('lead.squad.openSession')}<Icon name="arrow-right-s" className="size-3.5" /></Button> : null}
  </div>;
}

function Attempts({ details, directory, open, task }: Scope & Pick<Props, 'open' | 'task'>) {
  const { t, locale } = useI18n();
  const date = useLeadDate();
  type Attempt = NonNullable<SquadDetail['history']>[number];
  const attempts = new Map<number, Attempt>();
  for (const entry of details.history ?? []) attempts.set(entry.attempt, entry);
  for (const entry of details.intervals ?? []) attempts.set(entry.attempt, { ...attempts.get(entry.attempt), ...entry });
  if (!attempts.size) return null;
  const last = Math.max(...attempts.keys());
  return <section className="space-y-2">
    <h4 className={caption}>{t('lead.squad.attempts')}</h4>
    {Array.from(attempts.values(), entry => {
      const { startedAt, finishedAt, spent, report } = entry;
      const updates = entry.updates ?? (entry.attempt === last && finishedAt === undefined ? details.updates : undefined);
      const cost = spent && (!spent.missing || spent.cost > 0) ? spent.cost.toLocaleString(locale, {
        style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 4,
      }) + (spent.missing ? '*' : '') : undefined;
      const duration = startedAt != null && finishedAt != null ? formatTelemetryDuration(finishedAt - startedAt) : undefined;
      const metrics = [startedAt != null ? date(startedAt) : undefined, duration, cost,
        spent && (!spent.missing || spent.tokens > 0) ? `${formatTelemetryTokens(spent.tokens)} ${t('chat.workStatus.telemetry.tokens')}${spent.missing ? '*' : ''}` : undefined];
      const outcome = squadOutcome(entry.outcome ?? report?.outcome, t);
      return <article key={entry.attempt} className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <h5 className="font-medium">{t('lead.squad.attempt', { number: entry.attempt })}</h5>
          {entry.phase ? <bdi>{entry.phase}</bdi> : null}
          {outcome ? <span>{outcome}</span> : null}
        </div>
        <div className={caption}>
          <div className="tabular-nums"><bdi>{metrics.filter(Boolean).join(' · ')}</bdi></div>
        </div>
        {entry.reason ? <p dir="auto" className={prose}>{entry.reason}</p> : null}
        {entry.artifacts?.length ? <TaskReport report={{ artifacts: entry.artifacts }} details={details} directory={directory} /> : null}
        {updates?.length ? <LeadDisclosure id={`progress:${entry.attempt}`} title={`${t('workflows.panel.view.progress')} · ${updates.length}`}>
          {updates.map((update, index) => <div key={index} className="space-y-1 pb-2">
            {update.outcome ? <span>{squadOutcome(update.outcome, t)}</span> : null}
            <TaskReport report={update} progress details={details} directory={directory} />
            {update.waitingFor && update.waitingFor !== update.summary ? <p dir="auto" className={prose}>{update.waitingFor}</p> : null}
          </div>)}
        </LeadDisclosure> : null}
        {report && (entry.attempt !== last || report.summary !== details.summary
          || report.artifacts?.some(artifact => !details.artifacts?.some(current => current.id === artifact.id))
          || report.findings?.some(finding => !details.findings?.some(current => current.id === finding.id))
          || report.evidence?.some(line => !details.evidence?.includes(line)))
          ? <TaskReport report={report} details={details} directory={directory} /> : null}
        <Worker info={entry} role={task.role} open={open} attempt={entry.attempt} />
      </article>;
    })}
  </section>;
}

export function SquadTask({ task, details, tasks, pools, open, select, directory }: Props) {
  const { t } = useI18n();
  const date = useLeadDate();
  const { poolId, key, verifies, followUp } = details;
  const links = (heading: string, keys: string[], target = poolId) => keys.length ? <section>
    <h4 className={caption}>{heading}</h4>
    {keys.map(id => {
      const linked = target === poolId ? tasks.find(candidate => candidate.key === id) : undefined;
      const source = pools.find(pool => pool.poolId === target);
      return <button key={id} type="button" className={row} onClick={() => select(id, target)}>
        <bdi className="min-w-0 flex-1">{linked ? squadTaskTitle(linked, tasks, t) : source ? squadTitle(source, pools, t) : t('lead.poolUnavailable')}</bdi>
        {linked?.outcome ? <span className={caption}>{squadOutcome(linked.outcome, t)}</span> : null}
        <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" />
      </button>;
    })}
  </section> : null;
  const verification = tasks.filter(candidate => candidate.verifies === key);
  const followups = tasks.filter(({ followUp: source }) => source && storedPoolId(source.squadId) === poolId && source.key === key);
  const related = pools.flatMap(pool => (pool.followUps ?? []).filter(link => pool.poolId !== poolId
    && storedPoolId(link.followUp.squadId) === poolId && link.followUp.key === key).map(link => ({ pool, link })));
  return <div key={JSON.stringify([directory, details.sessionId, poolId, key])}
    className="min-w-0 space-y-4 typography-meta text-foreground [overflow-wrap:anywhere]">
    <TaskReport report={details} details={details} directory={directory} />
    {details.question ? <p dir="auto" className={prose}>{details.question}</p> : null}
    {details.answer ? <p dir="auto" className={prose}>{details.answer}</p> : null}
    {details.reason && details.reason !== details.question && details.reason !== details.answer
      ? <p dir="auto" className={prose}>{details.reason}</p> : null}
    {verifies ? links(t('lead.squad.author'), [verifies]) : null}
    {followUp ? links(t('lead.squad.verification'), [followUp.key], storedPoolId(followUp.squadId)) : null}
    {links(t('lead.squad.verification'), verification.map(item => item.key))}
    {followups.length || related.length ? <section>
      <h4 className={caption}>{t('lead.squad.followups')}</h4>
      {[...followups.map(item => ({ key: item.key, title: squadTaskTitle(item, tasks, t), poolId, source: item.followUp })),
        ...related.map(({ pool, link }) => ({ key: link.key, title: link.title || squadTitle(pool, pools, t), poolId: pool.poolId, source: link.followUp }))].map(item => {
        const attempt = details.history?.find(entry => entry.attempt === item.source?.attempt);
        const finding = (attempt?.report?.findings ?? details.findings)?.find(value => value.id === item.source?.findingId);
        return <button type="button" key={`${item.poolId}:${item.key}`} className={row} data-squad-followup={item.key}
          onClick={() => select(item.key, item.poolId)}>
          <span className="min-w-0 flex-1">
            <bdi>{item.title}</bdi>
            {finding ? <bdi className={`block ${caption}`}>{finding.title}</bdi> : null}
          </span>
          <Icon name="arrow-right-s" className="size-3.5 shrink-0 text-muted-foreground" />
        </button>;
      })}
    </section> : null}
    {links(t('lead.squad.dependencies'), details.dependsOn.filter(id => id !== verifies))}
    {details.decisions?.length ? <section className="space-y-1">
      <h4 className={caption}>{t('lead.decisions')}</h4>
      {details.decisions.map((decision, index) => <article key={index}>
        <div className={caption}>
          {decision.action === 'squad.accept' ? t('lead.squad.accepted') : decision.action === 'squad.rework' ? t('lead.squad.returned') : <bdi>{decision.action}</bdi>}
          {' · '}{t('lead.squad.attempt', { number: decision.attempt })} · {decision.by === details.sessionId
            ? t('sessions.sidebar.session.leadMark') : <bdi>{decision.by}</bdi>} · <bdi>{date(decision.at)}</bdi>
        </div>
        <p dir="auto" className={prose}>{decision.reason}</p>
      </article>)}
    </section> : null}
    <Attempts details={details} directory={directory} open={open} task={task} />
    <div>
    {!details.intervals?.length && !details.history?.length ? <Worker info={task} role={task.role} open={open} /> : null}
    <LeadDisclosure id="instructions" title={t('lead.squad.instructions')}>
      <p dir="auto" className={prose}>{details.brief}</p>
      {details.phases?.map(phase => <section key={phase.name} className="mt-2">
        <h4 dir="auto" className="oc-ui-start-align font-medium">{phase.name}</h4>
        <p dir="auto" className={prose}>{phase.brief}</p>
        {phase.resources.length ? <p className={caption}>{t('lead.poolResources')} · <bdi>{phase.resources.join(', ')}</bdi></p> : null}
      </section>)}
      {details.acceptance ? <>
        <h4 className={`mt-2 ${caption}`}>{t('lead.squad.acceptance')}</h4>
        <p dir="auto" className={prose}>{details.acceptance}</p>
      </> : null}
      {details.resources.length ? <p className="mt-2"><span className={caption}>{t('lead.poolResources')} · </span><bdi>{details.resources.join(', ')}</bdi></p> : null}
    </LeadDisclosure>
    </div>
  </div>;
}
