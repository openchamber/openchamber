import { useEffect } from 'react';
import { useComposerDraftTarget } from '@/hooks/useComposerAddress';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

export function useWalkthroughCommitDraftMigration(
  directory: string,
  runtimeKey: string,
  commitHash: string | null,
  legacyPaths: ReadonlyMap<string, string>,
) {
  const sessionDirectory = useSessionUIStore((state) => state.currentSessionId
    ? state.getDirectoryForSession(state.currentSessionId)
    : null);
  const draftTarget = useComposerDraftTarget(sessionDirectory);

  useEffect(() => {
    if (!commitHash || !draftTarget || draftTarget.directory !== directory) return;
    useInlineCommentDraftStore.getState().migrateCommitDraftLabels({ ...draftTarget, runtimeKey }, commitHash, legacyPaths);
  }, [commitHash, directory, draftTarget, legacyPaths, runtimeKey]);
}
