import type { Session } from '@/lib/opencode/model';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

const EMPTY_SESSIONS: Session[] = [];

export const usePaletteSessions = (listed: boolean) => ({
  activeSessions: useGlobalSessionsStore((state) => (listed ? state.activeSessions : EMPTY_SESSIONS)),
  archivedSessions: useGlobalSessionsStore((state) => (listed ? state.archivedSessions : EMPTY_SESSIONS)),
});

export function activeSearchMetadata(
  sessions: readonly Session[],
  projectLabelForDirectory: (directory: string | null) => string | null,
  registeredWorktreeText: (directory: string | null) => string,
  branchForSession: (id: string, directory: string | null) => string | null,
) {
  const labels = new Map<string | null, { project: string | null; worktree: string }>();
  return sessions.map((session) => {
    const directory = resolveGlobalSessionDirectory(session);
    let label = labels.get(directory);
    if (!label) {
      label = { project: projectLabelForDirectory(directory), worktree: registeredWorktreeText(directory) };
      labels.set(directory, label);
    }
    return {
      sessionId: session.id,
      title: session.title ?? '',
      projectLabel: label.project,
      worktreeLabel: branchForSession(session.id, directory) ?? label.worktree,
      directory,
      archived: false,
      updatedAt: session.time?.updated,
    };
  });
}
