import { z } from 'zod';

export const ITEM_STATES = ['planned', 'ready', 'working', 'submitted', 'proving', 'landing', 'returned', 'unsubmitted', 'needs decision', 'stopped', 'landed', 'dropped'] as const;
export type ItemState = typeof ITEM_STATES[number];

export type Owed = 'work' | 'verdict';

export const LISTS = ['unfinished', 'finished'] as const;
export type List = typeof LISTS[number];

export interface BoardItem {
  id: string;
  kind: 'task' | 'session' | 'run';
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
  lands?: true | undefined;
  settledBy?: string | undefined;
  owed?: Owed | undefined;
  raw?: { tokens: number; cost: number } | undefined;
  limit?: number | undefined;
  overBudget?: boolean | undefined;
  free?: boolean | undefined;
  sessionId: string | null;
}

export interface Placed {
  state: ItemState;
  since: number | null;
  why: string | null;
  stuck?: boolean;
  settledBy?: string;
  owed?: Owed | undefined;
  free?: boolean;
}

export interface Spend {
  tokens: number | null;
  cost: number | null;
  missing: number;
  own: number | null;
}

export interface Board {
  at: number;
  complete: boolean;
  items: BoardItem[];
  closedTasks: number;
  spend: Spend;
  unread: string[];
  copies: string[];
  cap: string[];
  costs: string[];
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
