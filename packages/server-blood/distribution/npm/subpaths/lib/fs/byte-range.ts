import { binding } from '../../native.js';

type Range = { kind: 'range'; start: number; end: number } | { kind: 'whole' | 'unsatisfiable' };
export const resolveByteRange = binding<(header: string | string[] | undefined, size: number) => Range>('other.resolveByteRange');
