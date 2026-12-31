import { z } from 'zod';

export const ITEM_STATES = ['planned', 'ready', 'working', 'submitted', 'needs decision', 'stopped', 'landed', 'dropped'] as const;
export type ItemState = typeof ITEM_STATES[number];

export type Owed = 'work' | 'verdict';

export const LISTS = ['unfinished', 'finished'] as const;
export type List = typeof LISTS[number];

export const CAUSES = [
  'noResult', 'idle', 'notStarted', 'asksInSession', 'needsLead', 'waits', 'toJudge', 'failed', 'machineSilent', 'squadPaused', 'agentLimit', 'workerBusy',
  'dependsOn', 'lockHeld', 'stopping', 'silent', 'checkRuns', 'settlesCheck', 'waitsAcceptance', 'correctionLimit', 'agents', 'declined', 'proof', 'joining',
] as const;

export interface Cause {
  code: typeof CAUSES[number];
  name?: string | undefined;
  count?: number | undefined;
  of?: number | undefined;
  at?: number | undefined;
}

interface Told {
  cause?: Cause | undefined;
  said?: string | null | undefined;
}

export interface BoardItem extends Told {
  result?: { conclusion?: string; summary: string; remaining?: string | undefined } | undefined;
  wake?: string;
  machineId?: string | undefined;
  id: string;
  kind: 'task' | 'session' | 'run' | 'squad';
  title: string;
  outcome: string;
  state: ItemState;
  stuck: boolean;
  since: number | null;
  why: string | null;
  worker: string | null;
  machine: string | null;
  attempts: number;
  tokens: number | null;
  cost: number | null;
  resultAt: number | null;
  settledBy?: string | undefined;
  owed?: Owed | undefined;
  sessionId: string | null;
  model?: string | null | undefined;
}

export interface Placed extends Told {
  state: ItemState;
  since: number | null;
  why: string | null;
  stuck?: boolean;
  settledBy?: string;
  owed?: Owed | undefined;
}

export interface Spend {
  tokens: number | null;
  cost: number | null;
  missing: number;
  own: number | null;
}

export interface Board {
  squadWakes?: string[];
  at: number;
  complete: boolean;
  items: BoardItem[];
  closedTasks: number;
  spend: Spend;
  unread: string[];
}

const EXAMPLE = 'Read the whole board with no parameters, one item with {item:"squad_…/build"}, a whole list with {item:"unfinished"} or {item:"finished"}, or mark work you have judged with {judged:["ses_…","squad_…/build"]} or {judged:["finished"]}.';

const id = z.string().trim().min(1).max(300);
export const boardInput = z.strictObject({ item: id.optional(), judged: z.array(id).min(1).max(400).optional() })
  .refine(({ item, judged }) => !item || !judged, 'Send item or judged, not both');
export const inputError = (error: z.ZodError) => `lead.board takes item, one id, or judged, a list of ids: ${error.issues[0]?.message ?? 'invalid input'}. ${EXAMPLE}`;

export const oneLine = (value: string, limit: number) => {
  const line = value.replace(/\s+/g, ' ').trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
};

export const minutesBetween = (from: number, to: number) => Math.max(0, Math.floor((to - from) / 60_000));

export const waitingFor = (what: string, since: number | null | undefined, lastOutputAt: number | null | undefined) => {
  const start = since == null ? '' : ` since ${new Date(since).toISOString()}`;
  const output = lastOutputAt == null ? '' : `, last output ${new Date(lastOutputAt).toISOString()}`;
  return `waits for ${oneLine(what, 82)}${start}${output}`;
};
