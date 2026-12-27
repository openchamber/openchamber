import { OPEN_STATES, type LandingRecord, type LandingState } from '../landing/contracts.js';
import { decide, newWorkFor } from '../landing/desk.js';
import type { LandingView } from '../landing/runtime.js';
import { minutesBetween, oneLine, type BoardItem } from './contracts.js';
import { age, type ItemDetails } from './render.js';

const RUNNING: readonly LandingState[] = ['proving', 'landing'];

const recordOf = (records: readonly LandingRecord[], item: string) => {
  const own = records.filter((record) => record.item === item);
  return own.findLast(({ state }) => RUNNING.includes(state)) ?? own.findLast(({ state }) => OPEN_STATES.includes(state))
    ?? own.filter(({ endedAt }) => endedAt !== undefined).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))[0];
};

const queueText = (record: LandingRecord, { branches }: LandingView) => (branches.has(record.project)
  ? 'waits in the landing queue' : 'landing was turned off for its project, so it waits');

const covers = ({ endedAt = 0 }: LandingRecord, { lands, resultAt }: BoardItem) => lands === true || (resultAt ?? 0) <= endedAt;
const settled = (item: BoardItem, record: LandingRecord) => (item.state === 'submitted' || item.state === 'landed') && covers(record, item);

const overlay = (item: BoardItem, record: LandingRecord, view: LandingView): BoardItem => {
  const { state, at: since, why = null, commit } = record;
  const { stuck: _, ...rest } = item;
  const quiet = { ...rest, stuck: false, since };
  switch (state) {
    case 'proving': return item.state === 'needs decision' ? item : { ...quiet, state, why: why ?? 'the server runs its proof', cause: { code: 'proof' }, said: why };
    case 'landing': return item.state === 'needs decision' ? item : { ...quiet, state, why: why ?? 'the server puts it on the branch', cause: { code: 'joining' }, said: why };
    case 'decision': return item.state === 'needs decision' ? item : { ...quiet, state: 'needs decision', why: `did not land: ${why ?? 'no reason given'}`, cause: { code: 'didNotLand' }, said: why, settledBy: 'lead.landing' };
    case 'judge': return item.state === 'submitted' ? { ...item, owed: 'work', why: `lands after you accept it: ${item.why ?? ''}`, cause: { code: 'landsAfterAccept' } } : item;
    case 'queued': return item.state === 'submitted' || item.state === 'landed' ? { ...quiet, state: 'proving', why: queueText(record, view), cause: { code: view.branches.has(record.project) ? 'inQueue' : 'landingOff' }, said: null } : item;
    case 'returned': return ['working', 'ready', 'submitted'].includes(item.state) ? { ...item, state, since, cause: item.stuck && item.cause ? item.cause : { code: 'returned', count: record.returns }, said: why, why: `return ${record.returns}, ${why ?? 'no reason given'}${item.state === 'working' && item.why ? `; ${item.why}` : ''}` } : item;
    case 'unsubmitted': return item.state === 'submitted' || (item.state === 'landed' && item.why === null) ? { ...item, state, since, why, cause: { code: 'notSubmitted' }, said: why } : item;
    case 'landed': return settled(item, record) ? { ...quiet, state, why: commit ? `landed as ${commit.slice(0, 12)}` : why, cause: { code: 'onBranch', name: commit?.slice(0, 12) }, said: null } : item;
    case 'dropped': return settled(item, record) ? { ...quiet, state, why, cause: undefined, said: why } : item;
    case 'closed': return item;
  }
};

const synthetic = ({ item, title, worker, returns, submitted }: LandingRecord): BoardItem => ({
  id: item, kind: 'session', title: oneLine(title, 100), outcome: oneLine(title, 100), state: 'submitted', stuck: false, since: submitted, why: null,
  worker, machine: null, attempts: returns + 1, tokens: null, cost: null, resultAt: submitted, sessionId: item,
});

export const landingItems = (items: readonly BoardItem[], view: LandingView): BoardItem[] => {
  const known = new Set(items.map(({ id }) => id));
  const lost = view.records.filter(({ item, state }) => item.startsWith('ses_') && !known.has(item) && OPEN_STATES.includes(state));
  const all = [...items, ...new Map(lost.map((record) => [record.item, synthetic(record)])).values()];
  return all.map((item) => {
    const record = recordOf(view.records, item.id);
    return record ? overlay(item, record, view) : item;
  });
};

const nextFor = (record: LandingRecord, { state, settledBy }: BoardItem, native: string | null) => {
  const { item } = record;
  const drop = `lead.landing with item:"${item}", decision:"drop", reason`;
  switch (record.state) {
    case 'judge': return state === 'submitted' ? `${native ?? ''}\nIt lands after you accept it${item.startsWith('ses_') ? ' with judged' : ''}. If it is not needed: ${drop}.` : native;
    case 'queued': case 'proving': case 'landing': return `Nothing is owed: the server goes on with it by itself. To stop it: ${drop}.`;
    case 'returned': return `Nothing is owed: its worker has it back. To stop it: ${drop}.`;
    case 'decision': return settledBy === 'lead.landing' ? decide(record) : native;
    case 'unsubmitted': return `Next: ${newWorkFor(record)} to have it submitted with land, or ${drop}. The copy stays as it is.`;
    default: return native;
  }
};

export const landingDetails = (details: ItemDetails, item: BoardItem, view: LandingView, now: number): ItemDetails => {
  const record = recordOf(view.records, item.id);
  if (!record || record.state === 'closed' || (record.endedAt !== undefined && !covers(record, item))) return details;
  const { project, directory, state, at, why, commit, log, returns } = record;
  const branch = view.branches.get(project);
  const lines = [
    `Landing: ${state} for ${age(at, now)}${why ? `. ${oneLine(why, 600)}` : ''}`,
    `- project ${project}, ${branch ? `branch ${branch}` : 'landing is off'}`, `- copy ${directory}`,
    ...(commit ? [`- commit ${commit}`] : []), ...(returns ? [`- returned ${returns} times`] : []), ...(log ? [`- log ${log}`] : []),
  ];
  return { ...details, reports: [...details.reports, lines.join('\n')], next: nextFor(record, item, details.next) };
};

export const copiesLines = ({ copies }: LandingView, now: number) => copies.flatMap(({ project, total, changed: [oldest, ...rest] }) => (oldest
  ? [`Copies nobody claims in ${project}: ${rest.length + 1} of ${total} hold changes, the oldest untouched for ${age(oldest.touched, now)}, ${[oldest, ...rest].filter(({ touched }) => minutesBetween(touched, now) >= 60).length} for over an hour. lead.landing lists them.`] : []));
