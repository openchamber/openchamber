import { binding } from '../../native.js';

export const parseFileNameQuery = binding<(value: string) => string | null>('other.fileQuery');
