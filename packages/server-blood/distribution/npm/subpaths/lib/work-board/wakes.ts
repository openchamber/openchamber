import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { shownId } from '../pools/names.js';
import { parseInput, type WakeChoice } from '../watch/contracts.js';
import type { Board, BoardItem } from '../../../contracts/lib/work-board/contracts.js';
import type { WorkBoard as LegacyBoard } from '../../../contracts/lib/work-board/board.js';

export interface Wakes {
  read(owner: string): { revision: string; requests: { item: string; done: boolean; muted?: boolean | undefined }[] };
  change(owner: string, item: string, choice: WakeChoice | false, revision: string): void;
}
export type Unit = Omit<BoardItem, 'kind' | 'cause'> & {
  kind: BoardItem['kind'] | 'squad';
  machineId?: string | undefined;
  wake?: string;
  result?: { conclusion?: string; summary: string; remaining?: string | undefined } | undefined;
  cause?: BoardItem['cause'] | { code: 'agentLimit' };
};
export type UnitBoard = Omit<Board, 'items'> & { items: Unit[]; squadWakes?: string[] };
export interface WorkBoard {
  items(owner: string): Promise<UnitBoard>;
  units(owner: string): Promise<UnitBoard>;
  batches(owner: string): Map<string, string>;
  execute(owner: string, input: Parameters<LegacyBoard['execute']>[1], wakes?: Wakes): ReturnType<LegacyBoard['execute']>;
}
interface SquadSource {
  pool: {
    poolId: string; state: string; title?: string | undefined; goal: string;
    requests?: { batch: number; result?: object | undefined; outcome: string }[] | undefined;
    tasks: { key: string; batch?: number | undefined; firstEnding?: object | undefined }[];
  };
}
const request = z.object({
  item: z.string().min(1),
  wakeOnDone: z.union([z.literal(false), z.literal(true).transform(() => ({})),
    z.strictObject({ note: z.string().trim().min(1).max(500).optional() })]),
});
const batches = binding<(squads: SquadSource[], label: typeof shownId) => Map<string, string>>('board.batches');
const decorate = binding<(items: Unit[], state: ReturnType<Wakes['read']>, active: Map<string, string>) => string[]>('board.wakes');
const target = binding<(items: Unit[], id: string) => string | undefined>('board.target');
export const activeBatches = (squads: SquadSource[]): Map<string, string> => batches(squads, shownId);
export function showWakes(owner: string, items: Unit[], wakes: Wakes, squads: SquadSource[]): string[] {
  return decorate(items, wakes.read(owner), activeBatches(squads));
}
export async function changeWake(owner: string, input: { item?: unknown; wakeOnDone?: unknown },
  board: Pick<WorkBoard, 'items' | 'batches'>, wakes: Wakes): Promise<{ item: string; wakeOnDone: boolean }> {
  const { item, wakeOnDone } = parseInput(request.safeParse(input));
  const { revision } = wakes.read(owner);
  let id = item;
  if (item.startsWith('squad_')) {
    if (!board.batches(owner).has(item)) {
      throw new OpenChamberControlError('Use a running squad batch id from lead.board, such as squad_…#1.', 404);
    }
  } else {
    const key = target((await board.items(owner)).items, item);
    if (!key) throw new OpenChamberControlError('Use a running session or squad batch from lead.board.', 404);
    id = key;
  }
  wakes.change(owner, id, wakeOnDone, revision);
  return { item, wakeOnDone: Boolean(wakeOnDone) };
}
