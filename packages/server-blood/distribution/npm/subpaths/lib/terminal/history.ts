import { binding } from '../../native.js';
import type { sanitizeTerminalHistoryChunk as contract } from '../../../contracts/lib/terminal/history.js';

export const sanitizeTerminalHistoryChunk = binding<typeof contract>('spaces.history');
