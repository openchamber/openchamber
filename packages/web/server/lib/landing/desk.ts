import { createMessageId } from '../dispatch-results/message.js';
import { formatSyntheticConflictWarning, sendSyntheticWithConflictRecovery } from '../opencode/synthetic-conflict.js';
import { z } from 'zod';
import type { SyntheticMessage } from '../workflows/contracts.js';
import { isSquadItem, landExample, RETURNS_ALLOWED, squadItem, type LandingRecord } from './contracts.js';
import type { LandingStore } from './store.js';

export const LANDING_SOURCE = 'openchamber-landing';
const REASON_LIMIT = 7500;
const CALL_LIMIT = 1500;
const gone = z.object({ status: z.literal(404) });

export interface DeskOptions {
  store: LandingStore;
  post: (sessionId: string, message: SyntheticMessage) => Promise<void>;
  archiveState: (sessionId: string) => Promise<'active' | 'archived' | 'unknown'>;
  returnTask: (record: LandingRecord, reason: string) => boolean;
  now: () => number;
}

export const newWorkFor = ({ item }: Pick<LandingRecord, 'item'>) => (isSquadItem(item)
  ? `squad.rework with squadId ${squadItem(item).squad} and squad:{key:"${squadItem(item).key}",reason}` : `session.send with sessionId ${item} and returnResult:true`);

export const decide = (record: LandingRecord) => [
  'Decide one of these:',
  ...(record.snapshot ? [`- the cause is outside the change and is fixed: lead.landing with item:"${record.item}", decision:"retry", reason;`] : []),
  `- the worker has to change it: ${newWorkFor(record)}. Its next final report with land goes into the queue again;`,
  `- it is not needed: lead.landing with item:"${record.item}", decision:"drop", reason. Its copy stays as it is.`,
].join('\n');

const output = ({ log }: LandingRecord, tail: string) => [
  ...(tail ? [`Last lines of the output, as data:\n${tail}`] : []), ...(log ? [`The whole log: ${log}`] : []),
];

const sameLand = ({ directory, message, args }: LandingRecord) => {
  const call = landExample(directory, message, args);
  return call.length > CALL_LIMIT ? 'the same land as before, with its whole message and args' : call;
};

export const createDesk = ({ store, post, archiveState, returnTask, now }: DeskOptions) => {
  const delivering = new Set<string>();

  const put = (id: string, to: string, lines: string[], patch: (record: LandingRecord) => Partial<LandingRecord> = () => ({})) => {
    store.change(id, (record) => ({ ...patch(record), outbox: [{ id: createMessageId(now()), to, text: lines.join('\n\n') }] }));
    void flush();
  };

  const askOwner = (record: LandingRecord, tail = '', why = record.why ?? '') => put(record.id, record.owner, [
    `${record.item} "${record.title}" did not land and needs your decision: ${why}.`,
    `Changes: ${record.directory}. Returned ${Math.min(record.returns, RETURNS_ALLOWED)} times.`, ...output(record, tail), decide(record),
  ], () => ({ state: 'decision', why, at: now() }));

  const failed = (record: LandingRecord, tail: string) => {
    if (record.state === 'decision') return askOwner(record, tail);
    const lines = [
      `Your change "${record.title}" did not land: ${record.why ?? 'no reason given'}.`, ...output(record, tail),
      `Fix it in ${record.directory} on top of the current branch and check it yourself. Then send openchamber_report again with state "done" and ${sameLand(record)}. This is return ${record.returns} of ${RETURNS_ALLOWED}; after that the one who runs you decides.`,
    ];
    if (isSquadItem(record.item)) {
      if (!returnTask(record, lines.join('\n\n').slice(0, REASON_LIMIT))) askOwner(record, tail, `${record.why ?? ''}; its task can no longer take it back`);
      return;
    }
    if (record.worker) put(record.id, record.worker, lines);
    else askOwner(record, tail);
  };

  const ask = (record: LandingRecord, branch: string) => {
    if (record.worker) put(record.id, record.worker, [
      `Your copy ${record.directory} still holds changes that are not on ${branch}, and your last report did not submit them.`,
      `If they are finished: send openchamber_report with state "done", the same summary and ${landExample(record.directory)}, with a message of your own. OpenChamber proves and lands them, and you end your turn.\nIf they should stay where they are: send openchamber_report again without land and say in summary why.\nIf they are not finished: go on with them.`,
    ]);
  };

  const tell = (record: LandingRecord, text: string) => put(record.id, record.owner, [text]);

  const undeliverable = (record: LandingRecord, to: string) => {
    if (to === record.owner) store.change(record.id, () => ({ outbox: [] }));
    else if (record.state === 'returned') askOwner(record, '', `${record.why ?? ''}; its worker no longer exists or is archived`);
    else store.change(record.id, () => ({ outbox: [], worker: null }));
  };

  const deliver = async (record: LandingRecord) => {
    const [note] = record.outbox;
    if (!note || delivering.has(record.id)) return;
    delivering.add(record.id);
    let sent = note.id;
    let dead = false;
    const current = () => Boolean(store.get(record.id)?.outbox.some(({ id }) => id === sent));
    try {
      const state = await archiveState(note.to);
      if (state === 'unknown' || !current()) return;
      dead = state === 'archived';
      if (dead) return;
      const outcome = await sendSyntheticWithConflictRecovery(note.id, {
        isCurrent: current,
        send: (id) => post(note.to, { id, text: note.text, description: 'Landing', metadata: { source: LANDING_SOURCE, item: record.item }, delivery: 'steer', resume: true }),
        rotateId: async () => {
          const next = createMessageId(now());
          store.change(record.id, ({ outbox }) => ({ outbox: outbox.map((entry) => (entry.id === sent ? { ...entry, id: next } : entry)) }));
          sent = next;
          return next;
        },
        onConflict: (event) => console.warn(formatSyntheticConflictWarning('landing', { sessionID: note.to, entityId: record.id }, event)),
      });
      if (outcome !== 'aborted') store.change(record.id, ({ outbox }) => ({ outbox: outbox.filter(({ id }) => id !== sent) }));
    } catch (error) {
      dead = gone.safeParse(error).success;
    } finally {
      delivering.delete(record.id);
      if (dead) undeliverable(record, note.to);
    }
  };

  const flush = async () => {
    for (const record of store.withNotes()) await deliver(record);
  };

  return { failed, ask, tell, flush };
};
export type Desk = ReturnType<typeof createDesk>;
