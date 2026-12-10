import { normalizeTerminalDirectory as normalizeDirectory } from './pathNormalization';
import { z } from 'zod';
import type { TerminalServerSession } from './api/types';
import { directoryKeyOn, locationOf } from './locations/directoryKey';

export const terminalModeSchema = z.enum(['interactive', 'command']);
export const terminalSessionPurposeSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('terminal') }),
  z.object({ type: z.literal('project-action'), actionId: z.string(), executionId: z.string(), agentSessionId: z.string().optional() }),
]);
const entrySchema = z.object({
  sessionId: z.string(),
  cwd: z.string(),
  status: z.enum(['running', 'exited']),
  createdAt: z.number().nullable().optional().transform((value) => value ?? null),
  mode: terminalModeSchema.optional(),
  purpose: terminalSessionPurposeSchema.optional(),
});
export const terminalSessionListSchema = z.object({ sessions: z.array(z.unknown()) })
  .catch(() => { throw new Error('Failed to list terminal sessions'); })
  .transform(({ sessions }) => sessions.flatMap(entry => {
    const session = entrySchema.safeParse(entry);
    return session.success ? [session.data] : [];
  }));

export function terminalSessionsOn(sessions: TerminalServerSession[], cwd: string): TerminalServerSession[] {
  const location = locationOf(cwd);
  return sessions.map(session => ({ ...session, cwd: directoryKeyOn(location, session.cwd) }));
}

export const groupTerminalSessionsByDirectory = (sessions: TerminalServerSession[]): Map<string, TerminalServerSession[]> => {
  const groups = new Map<string, TerminalServerSession[]>();
  for (const session of sessions) {
    const directory = normalizeDirectory(session.cwd);
    const group = groups.get(directory);
    if (group) group.push(session);
    else groups.set(directory, [session]);
  }
  return groups;
};
