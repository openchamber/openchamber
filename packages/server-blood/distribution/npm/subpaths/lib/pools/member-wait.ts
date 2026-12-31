import { binding } from '../../native.js';
import type { Pool, Item, Attempt } from './contracts.js';

export const parked = binding<(attempt: Attempt | undefined) => boolean | undefined>('squadPool.parked');
export const working = binding<(item: Item) => boolean | undefined>('squadPool.working');
export const allParked = binding<(tasks: Item[]) => Item[]>('squadPool.allParked');
export const parkedLines = binding<(tasks: Item[], now?: number) => string>('squadPool.parkedLines');
export const needs = binding<(attempt: Attempt | undefined, now: number) => string | undefined>('squadPool.needs');
export const memberResult = binding<(pool: Pool, attempt: Attempt) => string | undefined>('squadPool.memberResult');
export const observeMember = binding<(claim: Attempt, next: 'active' | 'idle' | 'job') => boolean>('squadPool.observeMember');
export const checkWait = binding<(pool: Pool, member: Item, ids: string[]) => void>('squadPool.checkWait');
