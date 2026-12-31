import { binding } from './native.js';
export const flags = binding<(raw: unknown, kind: string) => { branchWriteAccess?: boolean; writeAccess?: boolean }>('forges.flags');
export const matches = binding<(current: unknown, expected: unknown, operation?: string) => boolean>('forges.confirmBase');
export const assigneesMatch = binding<(issue: { number: number }, wanted: string[] | number[], write: boolean, number?: number,
  malformed?: (message: string) => Error, label?: string) => boolean>('forges.assignees');
export const outcome = (confirmed: boolean) => confirmed ? { state: 'succeeded', result: {} } : { state: 'outcome-unknown' };
