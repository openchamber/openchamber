import { binding } from '../../native.js';
import type { Pool } from './contracts.js';

export const titleInstruction = 'title is three to six words the user will read, in the language of the outcome, naming what the task delivers: "Project transfer between machines", not "Task 2" and not the key.';
export const coordinatorTitle = 'Squad coordinator';
export const readable = binding<(title?: string, key?: string) => string | undefined>('squadPool.readable');
export const deriveTitle = binding<(text: string, key?: string) => string>('squadPool.deriveTitle');
export const taskTitle = binding<(task: { title?: string | undefined; key: string; brief: string }) => string>('squadPool.taskTitle');
export const squadTitle = binding<(pool: { title?: string | undefined; poolId: string; goal: string }) => string>('squadPool.squadTitle');
export const namePool = binding<(pool: Pool) => Pool>('squadPool.namePool');
