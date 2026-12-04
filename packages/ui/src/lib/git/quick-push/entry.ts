export const resolveQuickPushSessionKey = (
  currentSessionId: string | null,
  newSessionDraftOpen: boolean,
): string | null => currentSessionId ?? (newSessionDraftOpen ? 'draft' : null);

export const canShowQuickPush = (
  sessionKey: string | null,
  directory: string | null,
  isGitRepo: boolean | null,
): boolean => Boolean(sessionKey && directory && isGitRepo === true);

export interface DraftQuickPushSelection {
  providerID: string;
  modelID: string;
  agent?: string;
  variant?: string | null;
}

interface MaterializedQuickPushSession {
  sessionId: string;
  directory?: string | null;
}

interface StartQuickPushFromDraftOptions {
  directory: string;
  selection: DraftQuickPushSelection;
  materialize: (selection: DraftQuickPushSelection) => Promise<MaterializedQuickPushSession | null>;
  run: (directory: string, sessionId: string) => Promise<unknown>;
}

type StartQuickPushFromDraftResult =
  | { status: 'started'; sessionId: string }
  | { status: 'failed'; error: Error };

export const startQuickPushFromDraft = async ({
  directory, selection, materialize, run,
}: StartQuickPushFromDraftOptions): Promise<StartQuickPushFromDraftResult> => {
  try {
    const created = await materialize(selection);
    if (!created || !created.sessionId) throw new Error('Failed to create a session for the quick push');
    await run(created.directory || directory, created.sessionId);
    return { status: 'started', sessionId: created.sessionId };
  } catch (error) {
    return {
      status: 'failed',
      error: error instanceof Error ? error : new Error(String(error)),
    };
  }
};
