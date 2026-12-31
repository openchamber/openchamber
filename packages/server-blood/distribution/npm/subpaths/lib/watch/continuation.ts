import { binding } from '../../native.js';
import type { SessionClient } from '../openchamber-sessions/opencode-client-contract.js';

export type Transcript = Awaited<ReturnType<SessionClient['message']['list']>>['data'];
const precaution = 'Verify what already exists before doing anything again. Never repeat an outward or irreversible act if you find evidence of it.';
export const resumeStep = `Your model step was interrupted. Continue from where you left off. ${precaution}`;
export const excerpt = binding<(text: string, limit: number) => string>('watch.excerpt');
const describe = binding<(session: string, records: Transcript, caution: string) => string>('watch.continuation');
export const continuation = (session: string, records: Transcript): string => describe(session, records, precaution);
