import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import { isSquadItem, OPEN_STATES, settingsSchema, type CopiesScan, type LandingRecord } from './contracts.js';
import { age } from '../work-board/render.js';
import { oneLine } from '../work-board/contracts.js';
import type { LandingQueue } from './queue.js';
import { describeSettings, SETTINGS_EXAMPLE, type LandingSettingsStore } from './settings.js';
import type { LandingStore } from './store.js';

const COPIES_SHOWN = 60;
const RECORDS_SHOWN = 40;
const EXAMPLES = `Read with no parameters. Propose with ${SETTINGS_EXAMPLE}. Turn off with landing:{off:true}. Settle an item with item:"ses_…", decision:"retry" or "drop" and reason.`;

const settleSchema = z.object({ item: z.string().trim().min(1), decision: z.enum(['retry', 'drop']), reason: z.string().trim().min(1).max(2000) });
const placeSchema = z.object({ directory: z.string().trim().min(1).optional(), off: z.literal(true).optional() });
const fieldsSchema = z.looseObject({});

type Input = Pick<ControlInput, 'landing' | 'item' | 'decision' | 'reason'>;
interface Options {
  store: LandingStore;
  settings: LandingSettingsStore;
  queue: LandingQueue;
  directoryOf: (sessionId: string) => Promise<string | null>;
  now: () => number;
}

export const createLandingActions = ({ store, settings, queue, directoryOf, now }: Options) => {
  const copiesText = ({ at, total, changed }: CopiesScan) => {
    const [oldest] = changed;
    if (!oldest) return `Copies nobody claims, read ${age(at, now())} ago: none of ${total} hold changes.`;
    return [
      `Copies nobody claims, read ${age(at, now())} ago: ${changed.length} of ${total} hold changes, oldest first.`,
      ...changed.slice(0, COPIES_SHOWN).map(({ path, touched }) => `- ${path}, untouched for ${age(touched, now())}`),
      ...(changed.length > COPIES_SHOWN ? [`and ${changed.length - COPIES_SHOWN} more`] : []),
    ].join('\n');
  };

  const recordText = ({ item, title, state, at, why, directory }: LandingRecord) =>
    `- ${item} "${oneLine(title, 80)}": ${state} for ${age(at, now())}${why ? `, ${oneLine(why, 200)}` : ''}. ${directory}`;

  const read = async (project: string) => {
    const { approved, pending } = await settings.resolve(project);
    const open = store.openIn(project);
    const copies = store.copies(project);
    return [
      approved ? `Landing is on for ${project}. ${describeSettings(project, approved.settings)}` : `Landing is off for ${project}.`,
      ...(pending ? [`Waits for the user: ${describeSettings(project, pending.settings)} They press "Run workflow" on the card "turn-on-landing" in the chat of ${pending.by}.`] : []),
      ...(open.length ? [[`Items: ${open.length}`, ...open.slice(0, RECORDS_SHOWN).map(recordText)].join('\n')] : []),
      ...(copies && approved?.settings.copies ? [copiesText(copies)] : []),
      EXAMPLES,
    ].join('\n\n');
  };

  const change = async (session: string, directory: string, given: Input['landing']) => {
    const place = placeSchema.safeParse(given);
    const fields = fieldsSchema.safeParse(given);
    if (!place.success || !fields.success) throw new OpenChamberControlError(`landing is an object with the settings of a project. ${EXAMPLES}`, 400);
    const { off } = place.data;
    const { directory: chosen = directory, ...rest } = { ...fields.data, ...place.data };
    const project = await settings.projectOf(chosen);
    if (off) {
      if (Object.keys(rest).length > 1) throw new OpenChamberControlError('Send off alone, or the settings without off.', 400);
      const was = await settings.turnOff(project);
      await queue.abort((job) => job.project === project);
      return { landing: was ? `Landing is off for ${project}. Items on the way wait in the queue. Turning it on again takes the user.` : `Landing was not on for ${project}.` };
    }
    const { runId, description } = await settings.propose(settingsSchema.safeParse(rest), { id: session, directory }, project);
    return { runId, landing: `Asked the user: ${description} It is not on yet. They press "Run workflow" on the card "turn-on-landing" in this chat, or "Don't run". Nothing lands before that. Do not wait for it: end your turn or carry on.` };
  };

  const settle = async (session: string, input: Input) => {
    const parsed = settleSchema.safeParse(input);
    if (!parsed.success) throw new OpenChamberControlError(`To settle an item send item, decision "retry" or "drop", and reason. ${EXAMPLES}`, 400);
    const { item, decision, reason } = parsed.data;
    const found = store.ofItem(item).filter((record) => OPEN_STATES.includes(record.state));
    const record = found.at(-1);
    if (!record) throw new OpenChamberControlError(`${item} is not on its way to a branch. lead.landing with no parameters lists what is.`, 404);
    if (record.owner !== session) throw new OpenChamberControlError(`${item} belongs to ${record.owner}. Only the one who runs it settles it.`, 403);
    if (decision === 'drop') {
      const ids = found.map(({ id }) => id);
      for (const id of ids) store.change(id, () => ({ state: 'dropped', at: now(), endedAt: now(), why: reason, outbox: [] }));
      await queue.abort(({ id }) => ids.includes(id));
      queue.letGo(record);
      const landed = ids.map((id) => store.get(id)).find((one) => one?.state === 'landed');
      return { landing: landed ? `${item} had already landed${landed.commit ? ` as ${landed.commit}` : ''} when the drop arrived.` : `${item} is dropped. Its copy ${record.directory} stays as it is.` };
    }
    if (record.state !== 'decision') throw new OpenChamberControlError(`${item} is ${record.state}. Only an item that needs a decision is tried again.`, 409);
    if (!record.snapshot) throw new OpenChamberControlError(`${item} was never submitted, so there is nothing to try again. Have its worker report with land.`, 409);
    store.change(record.id, () => ({ state: 'queued', at: now(), returns: 0, runs: 0, why: undefined, told: undefined, outbox: [] }));
    void queue.pump();
    return { landing: `${item} is in the queue again${isSquadItem(item) ? '' : ', with the same snapshot'}.` };
  };

  const execute = async (session: string, input: Input) => {
    if (input.item !== undefined || input.decision !== undefined) return settle(session, input);
    const directory = await directoryOf(session);
    if (!directory) throw new OpenChamberControlError('This session has no directory on this machine, so it has no project to land in.', 400);
    if (input.landing !== undefined) return change(session, directory, input.landing);
    return { landing: await read(await settings.projectOf(directory)) };
  };

  return { execute };
};
