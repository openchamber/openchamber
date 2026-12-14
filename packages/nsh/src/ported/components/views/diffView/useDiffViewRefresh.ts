import { useEffect, useLayoutEffect, useRef } from "react";
import type { Dispatch, SetStateAction } from "react";

import type { DiffScrollAnchor } from "@/components/views/diffScrollAnchor";
import type { GitAPI } from "@/lib/api/types";
import { normalizePath } from "@/lib/pathNormalization";
import type { sessionEvents } from "@/lib/sessionEvents";
import type { useGitStore } from "@/stores/useGitStore";

type GitStore = ReturnType<typeof useGitStore.getState>;

type DiffViewRefreshOptions = {
  effectiveDirectory: string | undefined;
  setActiveDirectory: GitStore["setActiveDirectory"];
  ensureStatus: GitStore["ensureStatus"];
  git: GitAPI;
  runtimeKey: string;
  captureScrollAnchor: () => DiffScrollAnchor | null;
  restoreScrollAnchor: (anchor: DiffScrollAnchor) => void;
  clearDiffCache: GitStore["clearDiffCache"];
  setFileDiffRefreshNonce: Dispatch<SetStateAction<Map<string, number>>>;
  setWorkingTreeRevision: Dispatch<SetStateAction<number>>;
  fetchStatus: GitStore["fetchStatus"];
  fileDiffRefreshNonce: Map<string, number>;
  visible: boolean;
  onGitRefreshHint: typeof sessionEvents.onGitRefreshHint;
};

export function useDiffViewRefresh({
  visible, effectiveDirectory, setActiveDirectory, ensureStatus, git, runtimeKey, captureScrollAnchor,
  restoreScrollAnchor, clearDiffCache, setFileDiffRefreshNonce, setWorkingTreeRevision, fetchStatus,
  fileDiffRefreshNonce, onGitRefreshHint,
}: DiffViewRefreshOptions) {
  useEffect(() => {
    if (!visible || !effectiveDirectory) return;
    setActiveDirectory(effectiveDirectory);
    void ensureStatus(effectiveDirectory, git);
  }, [effectiveDirectory, setActiveDirectory, ensureStatus, git, visible]);

  const scope = JSON.stringify([runtimeKey, effectiveDirectory]);
  const deferred = useRef({ scope, paths: new Set<string>(), unscoped: false });
  const wasVisible = useRef(visible);
  const pendingAnchor = useRef<{ scope: string; value: DiffScrollAnchor } | null>(null);

  useEffect(() => {
    const resumed = visible && !wasVisible.current;
    wasVisible.current = visible;
    if (deferred.current.scope !== scope) {
      deferred.current = { scope, paths: new Set(), unscoped: false };
    }
    if (!effectiveDirectory) return;

    const directory = normalizePath(effectiveDirectory);
    const refresh = (paths: string[], unscoped: boolean) => {
      if (paths.length) {
        const anchor = captureScrollAnchor();
        pendingAnchor.current = anchor && { scope, value: anchor };
        clearDiffCache(effectiveDirectory, paths);
        setFileDiffRefreshNonce((previous) => {
          const next = new Map(previous);
          for (const path of paths) next.set(path, (next.get(path) ?? 0) + 1);
          return next;
        });
      }
      if (unscoped) setWorkingTreeRevision((previous) => previous + 1);
      void fetchStatus(effectiveDirectory, git, { silent: true });
    };

    const pending = deferred.current;
    if (visible && (resumed || pending.paths.size > 0 || pending.unscoped)) {
      refresh([...pending.paths], pending.unscoped);
      pending.paths.clear();
      pending.unscoped = false;
    }

    return onGitRefreshHint((hint) => {
      if (normalizePath(hint.directory) !== directory) return;
      const paths = hint.paths ?? [];
      if (visible) {
        refresh(paths, paths.length === 0);
        return;
      }
      pending.unscoped ||= paths.length === 0;
      for (const path of paths) pending.paths.add(path);
    });
  }, [
    captureScrollAnchor, clearDiffCache, effectiveDirectory, fetchStatus, git, onGitRefreshHint,
    scope, setFileDiffRefreshNonce, setWorkingTreeRevision, visible,
  ]);

  useLayoutEffect(() => {
    const anchor = pendingAnchor.current;
    pendingAnchor.current = null;
    if (anchor?.scope === scope) restoreScrollAnchor(anchor.value);
  }, [fileDiffRefreshNonce, restoreScrollAnchor, scope]);
}
