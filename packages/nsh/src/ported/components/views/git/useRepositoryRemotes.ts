import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { GitAPI, GitRemote } from '@/lib/api/types';

type Scope = {
  directory: string | null;
  isRuntimeCurrent: () => boolean;
};

const EMPTY_REMOTES: GitRemote[] = [];

export function useRepositoryRemotes(scope: Scope, git: Pick<GitAPI, 'getRemotes'>) {
  const active = useRef<{ scope: Scope; sequence: number } | null>(null);
  const [result, setResult] = useState<{ scope: Scope; remotes: GitRemote[] } | null>(null);

  useLayoutEffect(() => {
    active.current = { scope, sequence: 0 };
    return () => { active.current = null; };
  }, [scope]);

  const refreshRemotes = useCallback(async () => {
    const owner = active.current;
    if (owner?.scope !== scope || !scope.directory || !scope.isRuntimeCurrent()) return;
    const sequence = ++owner.sequence;
    const isCurrent = () => active.current === owner && owner.sequence === sequence && scope.isRuntimeCurrent();
    try {
      const remotes = await git.getRemotes(scope.directory);
      if (isCurrent()) setResult({ scope, remotes });
    } catch {
      if (isCurrent()) setResult(null);
    }
  }, [git, scope]);

  useEffect(() => {
    void refreshRemotes();
  }, [refreshRemotes]);

  const remotes = result?.scope === scope && scope.isRuntimeCurrent() ? result.remotes : EMPTY_REMOTES;
  return { remotes, refreshRemotes };
}
