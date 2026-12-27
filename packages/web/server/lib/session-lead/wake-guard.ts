import { z } from 'zod';
import { createMessageId } from '../dispatch-results/message.js';
import { LEAD_WATCH } from '../watch/contracts.js';

export const WAKE_GUARD_SOURCE = 'openchamber-wake-guard';
const SETTLE_MS = 3_000;
const ASK_AGAIN_MS = 4 * 60 * 60_000;
const NAMES_SHOWN = 5;

const at = z.object({ sessionId: z.string(), title: z.string().nullish(), state: z.string() });
export const teamSchema = z.object({
  members: z.array(at),
  squads: z.array(z.object({ squadId: z.string(), goal: z.string(), state: z.string(), running: z.number(), claimable: z.number() })),
});
export const waitsSchema = z.object({ waiting: z.array(z.unknown()) });
export const watchesSchema = z.object({ subscriptions: z.array(z.object({ watchId: z.string() })) });
export const schedulesSchema = z.object({ tasks: z.array(z.object({ enabled: z.boolean().optional(), targetSessionId: z.string().nullish() })) });
export const automationsSchema = z.array(z.object({ sessionID: z.string().nullish(), status: z.string() }));
export const runsSchema = z.object({ runs: z.array(z.object({ runId: z.string(), name: z.string(), state: z.string() })) });

type Read<T extends z.ZodType> = (id: string, directory: string) => Promise<z.infer<T>>;

export interface WakeGuardOptions {
  isLead: (id: string) => boolean;
  isIdle: (id: string, directory: string) => Promise<boolean>;
  readTeam: Read<typeof teamSchema>;
  readRuns: Read<typeof runsSchema>;
  readWaits: Read<typeof waitsSchema>;
  readWatches: Read<typeof watchesSchema>;
  readSchedules: Read<typeof schedulesSchema>;
  readAutomations: Read<typeof automationsSchema>;
  send: (id: string, directory: string, message: { id: string; text: string; metadata: { source: string; working: number } }) => Promise<void>;
  settleMs?: number;
}

interface Worker {
  id: string;
  name: string;
}

export const wakeGuardText = (workers: readonly Worker[]) => {
  const names = workers.slice(0, NAMES_SHOWN).map(({ name }) => name).join('; ');
  const more = workers.length > NAMES_SHOWN ? ` and ${workers.length - NAMES_SHOWN} more` : '';
  return [
    `You have ${workers.length} working (${names}${more}) and nothing set to wake you.`,
    'You hear when an agent stops, goes silent or needs a decision. Nothing tells you that a queue grows, a landing idles or finished work was never submitted.',
    'Set a wait now: wait.start with source "script" and the condition to notice (wait.list has ready scripts), or a timer. If none is needed, say why in one line.',
  ].join(' ');
};

export const createWakeGuard = ({ isLead, isIdle, readTeam, readRuns, readWaits, readWatches, readSchedules, readAutomations, send, settleMs = SETTLE_MS }: WakeGuardOptions) => {
  const asked = new Map<string, { at: number; workers: Set<string> }>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const working = async (id: string, directory: string): Promise<Worker[]> => {
    const [team, runs] = await Promise.all([
      readTeam(id, directory),
      readRuns(id, directory).then(({ runs: found }) => found, () => []),
    ]);
    return [
      ...team.members.filter(({ state }) => state === 'working' || state === 'waiting').map(({ sessionId, title }) => ({ id: sessionId, name: title ?? sessionId })),
      ...team.squads.filter(({ state, running, claimable }) => state === 'running' && running + claimable > 0).map(({ squadId, goal }) => ({ id: squadId, name: `squad: ${goal.slice(0, 80)}` })),
      ...runs.filter(({ state }) => state === 'running').map((run) => ({ id: run.runId, name: `workflow: ${run.name}` })),
    ];
  };

  const willWake = async (id: string, directory: string) => {
    const [waits, watches, schedules, scripts] = await Promise.all([
      readWaits(id, directory).then(({ waiting }) => waiting.length > 0),
      readWatches(id, directory).then(({ subscriptions }) => subscriptions.some(({ watchId }) => watchId !== LEAD_WATCH)),
      readSchedules(id, directory).then(({ tasks }) => tasks.some((task) => task.targetSessionId === id && task.enabled !== false), () => false),
      readAutomations(id, directory).then((automations) => automations.some(({ sessionID, status }) => sessionID === id && status === 'active'), () => false),
    ]);
    return waits || watches || schedules || scripts;
  };

  const check = async (id: string, directory: string) => {
    if (!isLead(id) || !await isIdle(id, directory)) return;
    const workers = await working(id, directory);
    const known = asked.get(id);
    if (workers.every((worker) => known?.workers.has(worker.id)) || (known && Date.now() - known.at < ASK_AGAIN_MS)) return;
    if (await willWake(id, directory)) return;
    if (!await isIdle(id, directory)) return;
    asked.set(id, { at: Date.now(), workers: new Set(workers.map((worker) => worker.id)) });
    await send(id, directory, { id: createMessageId(Date.now()), text: wakeGuardText(workers), metadata: { source: WAKE_GUARD_SOURCE, working: workers.length } });
  };

  const cancel = (id: string) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  };

  const turnEnded = (id: string, directory: string) => {
    if (!isLead(id)) return;
    cancel(id);
    const timer = setTimeout(() => {
      timers.delete(id);
      void check(id, directory).catch((error: Error) => console.warn('[session-lead] could not check what wakes a lead:', error.message));
    }, settleMs);
    timer.unref?.();
    timers.set(id, timer);
  };

  return { turnEnded, cancel, stop: () => { for (const id of timers.keys()) cancel(id); } };
};
