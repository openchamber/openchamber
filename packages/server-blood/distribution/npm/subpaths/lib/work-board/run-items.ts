import { binding } from '../../native.js';
import type { BoardItem } from './contracts.js';
import type { Run } from '../../../contracts/lib/work-board/run-items.js';
export type { Run };
export const runItem = binding<(run: Run) => BoardItem>('board.runItem');
