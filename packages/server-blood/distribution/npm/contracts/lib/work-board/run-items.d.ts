import type { summarizeRun } from '../workflows/engine/report.js';
import { type BoardItem } from './contracts.js';
export type Run = ReturnType<typeof summarizeRun>;
export declare const runItem: (run: Run) => BoardItem;
