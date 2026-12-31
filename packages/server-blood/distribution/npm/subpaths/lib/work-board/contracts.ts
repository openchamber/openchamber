import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/work-board/contracts.js';
import type { Unit, UnitBoard } from './wakes.js';

export type { ItemState, Owed, List, Spend } from '../../../contracts/lib/work-board/contracts.js';
export type BoardItem = Unit;
export type Board = UnitBoard;
export type Cause = NonNullable<BoardItem['cause']>;
export type Placed = Omit<API.Placed, 'cause'> & { cause?: Cause | undefined };
export const ITEM_STATES: typeof API.ITEM_STATES = ['planned', 'ready', 'working', 'submitted', 'needs decision', 'stopped', 'landed', 'dropped'];
export const LISTS: typeof API.LISTS = ['unfinished', 'finished'];
export const CAUSES = [
  'noResult', 'idle', 'notStarted', 'asksInSession', 'needsLead', 'waits', 'toJudge', 'failed', 'machineSilent', 'squadPaused',
  'noSlot', 'workerBusy', 'dependsOn', 'lockHeld', 'stopping', 'silent', 'checkRuns', 'settlesCheck', 'waitsAcceptance',
  'correctionLimit', 'agents', 'declined', 'proof', 'joining', 'agentLimit',
] as const;
const id = z.string().trim().min(1).max(300);
export const boardInput: typeof API.boardInput = z.strictObject({
  item: id.optional(), judged: z.array(id).min(1).max(400).optional(),
}).refine(value => !value.item || !value.judged, 'Send item or judged, not both');
export const inputError: typeof API.inputError = error =>
  `lead.board takes item, one id, or judged, a list of ids: ${error.issues[0]?.message ?? 'invalid input'}. Read the whole board with no parameters, one item with {item:"squad_…/build"}, a whole list with {item:"unfinished"} or {item:"finished"}, or mark work you have judged with {judged:["ses_…","squad_…/build"]} or {judged:["finished"]}.`;
export const oneLine: typeof API.oneLine = binding<typeof API.oneLine>('board.line');
export const minutesBetween: typeof API.minutesBetween = binding<typeof API.minutesBetween>('board.minutes');
export const waitingFor: typeof API.waitingFor = binding<typeof API.waitingFor>('board.waiting');
