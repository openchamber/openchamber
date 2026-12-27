import { minutesBetween, type Board, type ItemState } from '../work-board/contracts.js';
import type { SquadNote } from '../watch/contracts.js';
import { isSquadItem, OPEN_STATES, squadItem, type LandingRecord, type LandingState } from './contracts.js';
import { newWorkFor, type Desk } from './desk.js';
import type { Scan, ScanSources } from './scan.js';
import type { LandingSettingsStore } from './settings.js';
import type { LandingStore } from './store.js';

const HOUR_MS = 60 * 60_000;
const JUDGE_MS = 4 * HOUR_MS;
const MOVING: readonly ItemState[] = ['ready', 'working', 'proving', 'landing', 'returned', 'unsubmitted', 'needs decision'];
const ALL_LANDED = 'all landed';
const WATCHED: LandingState[] = ['judge', 'queued', 'proving', 'landing', 'unsubmitted'];

export interface LimitsOptions extends Pick<ScanSources, 'sessions' | 'busy'> {
  store: LandingStore;
  settings: LandingSettingsStore;
  desk: Desk;
  stillHolds: Scan['stillHolds'];
  leads: () => Iterable<string>;
  boardItems: (owner: string) => Promise<Pick<Board, 'items' | 'unread' | 'complete'>>;
  note: (owner: string, note: SquadNote) => Promise<boolean>;
  now: () => number;
}

const hours = (from: number, to: number) => {
  const minutes = minutesBetween(from, to);
  return minutes < 120 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
};

export const createLimits = ({ store, settings, desk, stillHolds, leads, boardItems, note, sessions, busy, now }: LimitsOptions) => {
  const allowed = async ({ state, project }: LandingRecord) => {
    if (state === 'unsubmitted') return HOUR_MS;
    if (state === 'judge' || state === 'queued') return JUDGE_MS;
    const { approved } = await settings.resolve(project);
    return (approved?.settings.minutes ?? 30) * 60_000;
  };

  const textFor = (record: LandingRecord) => {
    const { item, title, state, at, directory, why, log } = record;
    const named = `${item} "${title}"`;
    const waited = hours(at, now());
    if (state === 'unsubmitted') {
      return `${named} ended ${waited} ago and its copy ${directory} still holds changes that are not on the branch. ${record.worker ? 'Its worker was asked and did not submit them.' : 'A squad task is not asked by the server.'} Next: ${newWorkFor(record)} to have it submitted with land, or lead.landing with item:"${item}", decision:"drop", reason when it is not needed.`;
    }
    if (state === 'judge') return `${named} waits for your judgement for ${waited}. It lands after you accept it: lead.board with item:"${item}" shows how.`;
    const stage = state === 'queued' ? 'waits in the landing queue' : state === 'proving' ? 'is still being proved' : 'is still landing';
    return `${named} ${stage}, ${waited} by now${why ? `: ${why}` : ''}.${log ? ` The log: ${log}` : ''} lead.landing shows the queue.`;
  };

  const tell = async (record: LandingRecord) => {
    const mark = `${record.state}@${record.at}`;
    if (record.told === mark || now() - record.at < await allowed(record)) return;
    if (record.state === 'unsubmitted' && !await stillHolds(record)) {
      store.change(record.id, ({ state }) => (state === 'unsubmitted' ? { state: 'closed', endedAt: now(), why: 'its copy holds nothing new any more' } : null));
      return;
    }
    const text = textFor(record);
    const collected = await note(record.owner, { id: `landing_${record.id}_${mark}`, squad: record.item, kind: 'limit', text });
    if (!collected) desk.tell(record, text);
    store.change(record.id, () => ({ told: mark }));
  };

  const someoneRuns = async (owner: string) => {
    const running = await busy();
    return running.has(owner) || [...sessions()].some(({ id, parentID }) => parentID === owner && running.has(id));
  };

  const tellAllLanded = async (owner: string, from: number, items: Board['items']) => {
    const records = store.ofOwner(owner);
    const last = [...records].sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))[0];
    if (last?.state !== 'landed' || last.told === ALL_LANDED) return;
    const { id, item, title, commit, endedAt = 0 } = last;
    if (endedAt < from || records.some(({ state }) => OPEN_STATES.includes(state)) || items.some(({ state }) => MOVING.includes(state))) return;
    const ownSquad = isSquadItem(item) ? `${squadItem(item).squad}/` : null;
    const squad = items.filter((one) => ownSquad && one.id.startsWith(ownSquad));
    const toldBySquad = squad.some(({ state }) => state === 'submitted') && !squad.some(({ state }) => state === 'stopped' || state === 'planned');
    if (toldBySquad || items.some(({ resultAt }) => (resultAt ?? 0) > endedAt) || await someoneRuns(owner)) return;
    const text = `the last of your work landed: "${title}"${commit ? `, as ${commit.slice(0, 12)}` : ''}. Nothing of yours is working or on its way to the branch now. Start what is left of the goal, or finish and tell the user the result. lead.board shows what still waits for you.`;
    if (!await note(owner, { id: `all_landed_${id}`, squad: item, kind: 'landed', text })) desk.tell(last, `${item}: ${text}`);
    store.change(id, () => ({ told: ALL_LANDED }));
  };

  const checkBoard = async (owner: string, from: number) => {
    const open = new Set(store.ofOwner(owner).filter(({ state }) => WATCHED.includes(state)).map(({ item }) => item));
    const { items, unread, complete } = await boardItems(owner);
    if (complete && !unread.length) {
      await tellAllLanded(owner, from, items).catch((error: Error) => console.warn(`[landing] could not tell ${owner} that all its work landed:`, error.message));
    }
    for (const { id, title, state, since, free, attempts, resultAt } of items) {
      if (since === null || since < from || open.has(id)) continue;
      const waits = state === 'submitted' && now() - since > JUDGE_MS;
      const idle = state === 'ready' && free && now() - since > HOUR_MS;
      if (!waits && !idle) continue;
      const text = waits ? `${id} "${title}" is finished and waits for you for ${hours(since, now())}. lead.board with item:"${id}" shows the result and the next call.`
        : `${id} "${title}" is ready for ${hours(since, now())} and there are free slots. lead.board with item:"${id}" shows what holds it.`;
      await note(owner, { id: `limit_${id}_${state}_${attempts}_${state === 'ready' ? since : resultAt ?? since}`, squad: id, kind: 'limit', text });
    }
  };

  const check = async () => {
    const from = store.limitsFrom(now());
    for (const record of store.inStates(WATCHED)) {
      await tell(record).catch((error: Error) => console.warn(`[landing] could not check how long ${record.item} waits:`, error.message));
    }
    for (const owner of [...leads()]) {
      await checkBoard(owner, from).catch((error: Error) => console.warn(`[landing] could not read the board of ${owner}:`, error.message));
    }
  };

  return { check };
};
