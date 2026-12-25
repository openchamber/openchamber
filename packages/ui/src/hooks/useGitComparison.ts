import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GitDiffResponse } from '@/lib/api/types';
import { getCommitFileDiff, getCommitFiles, getGitCommitDiff, getGitRangeDiff, getGitRangeFiles, getGitRangeFileVersions } from '@/lib/gitApi';
import { refreshGitRemoteRef } from '@/lib/gitRemoteRefRefresh';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { useChangeRequestTerm } from '@/lib/source-control/providers/registry';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { SourceControlReadContext } from '@/lib/source-control/types';
import { sourceControlReadContextParts } from '@/lib/source-control/identity';
import type { WalkthroughSource } from '@/lib/walkthrough/types';
import { isImageFile } from '@/lib/toolHelpers';
import { useGitStore } from '@/stores/useGitStore';
import { fetchPullRequestDiff, fetchPullRequestFile, isPatchOfVersions } from '@/lib/diff/pullRequestDiff';
import { PullRequestSnapshotCache } from '@/lib/diff/pullRequestSnapshotCache';
import { refreshShown } from '@/lib/keepShown';
import { gitPushScopeKey, subscribeGitPush } from '@/lib/gitPushEvents';

export type GitComparisonSource = Extract<WalkthroughSource, { kind: 'branch' | 'commit' | 'pr' }>;

export interface GitComparisonFile {
  path: string;
  status: string;
  previousPath?: string;
  insertions: number;
  deletions: number;
  patch?: string;
  revision?: string;
}

type ComparisonFiles =
  | { key: string; status: 'loading' }
  | { key: string; status: 'ready'; files: GitComparisonFile[]; revision: number; refreshing: boolean }
  | { key: string; status: 'error'; message: string };

const sameFile = (a: GitComparisonFile, b: GitComparisonFile): boolean => (
  a.path === b.path && a.status === b.status && a.previousPath === b.previousPath && a.insertions === b.insertions
  && a.deletions === b.deletions && a.revision === b.revision && a.patch === b.patch
);
const keepSameFiles = (shown: GitComparisonFile[], read: GitComparisonFile[]): GitComparisonFile[] => (
  shown.length === read.length && shown.every((file, index) => sameFile(file, read[index])) ? shown : read
);

export function useGitComparison(
  directory: string | null,
  source: GitComparisonSource | null,
  enabled = true,
  revision = '',
  readContext: Readonly<SourceControlReadContext> | null = null,
  changeRequestProvider: string | null = null,
) {
  const { t } = useI18n();
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const changeRequestTerm = useChangeRequestTerm(readContext?.provider ?? changeRequestProvider);
  const authority = source?.kind === 'pr' && readContext ? JSON.stringify(sourceControlReadContextParts(readContext)) : '';
  const key = directory && source ? JSON.stringify([runtimeKey, directory, source, authority]) : null;
  const pushScope = gitPushScopeKey(directory ?? '', runtimeKey);
  const sourceRef = useRef({ directory, key, source, enabled, pushScope, readContext, authority });
  sourceRef.current = { directory, key, source, enabled, pushScope, readContext, authority };
  const [result, setResult] = useState<ComparisonFiles | null>(null);
  const resultRef = useRef(result);
  resultRef.current = result;
  const generation = useRef(0);
  const mountedRef = useRef(true);
  const lastBaseOidRef = useRef(new Map<string, string>());
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [prCache] = useState(() => new PullRequestSnapshotCache());
  const [pushRevision, setPushRevision] = useState(0);
  useEffect(() => subscribeGitPush((scope) => {
    prCache.invalidate(scope);
    if (scope !== sourceRef.current.pushScope || sourceRef.current.source?.kind !== 'pr') return;
    generation.current += 1;
    setPushRevision((value) => value + 1);
  }), [prCache]);

  const readRef = useRef<(force: boolean, options?: { skipRemoteRefresh?: boolean }) => Promise<void>>(async () => {});
  const read = useCallback(async (force: boolean, { skipRemoteRefresh = false }: { skipRemoteRefresh?: boolean } = {}) => {
    const { key: targetKey, source: target, enabled: active, readContext: context, authority: targetAuthority } = sourceRef.current;
    if (!enabled || !active || !key || targetKey !== key || !directory || !target) return;
    const settled = resultRef.current;
    if (!force && target.kind === 'commit' && settled?.key === key && settled.status === 'ready' && !settled.refreshing) return;
    const request = ++generation.current;
    const runtime = getRuntimeKey();
    if (
      !skipRemoteRefresh
      && target.kind === 'branch'
      && !target.baseRef.startsWith('refs/heads/')
      && target.baseRef.includes('/')
    ) {
      const baseOidKey = `${runtime}\0${directory}\0${target.baseRef}`;
      const priorOid = lastBaseOidRef.current.get(baseOidKey);
      void refreshGitRemoteRef(directory, { ref: target.baseRef, force })
        .then(({ updated, oid }) => {
          const moved = updated || Boolean(oid && priorOid && priorOid !== oid);
          if (oid) lastBaseOidRef.current.set(baseOidKey, oid);
          if (!moved) return;
          if (!mountedRef.current || getRuntimeKey() !== runtime) return;
          const activeTarget = sourceRef.current;
          if (!activeTarget.enabled || activeTarget.directory !== directory) return;
          if (activeTarget.source?.kind !== 'branch' || activeTarget.source.baseRef !== target.baseRef) return;
          void readRef.current(false, { skipRemoteRefresh: true });
        })
        .catch(() => undefined);
    }
    setResult((previous) => previous?.key === key && previous.status === 'ready' ? { ...previous, refreshing: true } : { key, status: 'loading' });
    const isCurrent = () => generation.current === request && getRuntimeKey() === runtime;
    const readFiles = async (): Promise<GitComparisonFile[]> => {
      if (target.kind === 'pr') {
        if (!context) throw new Error(t(changeRequestCopy('session.githubPrPicker.empty.notConnected', changeRequestTerm)));
        return prCache.load(pushScope, target, () => fetchPullRequestDiff(directory, target, context), force, targetAuthority);
      }
      if (target.kind === 'branch') {
        return (await getGitRangeFiles(directory, { base: target.baseRef, head: target.headRef, includeWorkingTree: true }))
          .map((file) => ({ ...file, insertions: 0, deletions: 0 }));
      }
      return (await getCommitFiles(directory, target.hash)).files
        .map((file) => ({ path: file.path, status: file.changeType, previousPath: file.previousPath, insertions: file.insertions, deletions: file.deletions }));
    };
    try {
      const shown = resultRef.current;
      const files = !force && shown?.key === key && shown.status === 'ready' && shown.files.length > 0 ? await refreshShown(readFiles, isCurrent) : await readFiles();
      if (!isCurrent()) return;
      setResult((previous) => previous?.key === key && previous.status === 'ready' && previous.files === files
        ? { ...previous, refreshing: false }
        : {
          key, status: 'ready', revision: request, refreshing: false,
          files: previous?.key === key && previous.status === 'ready' ? keepSameFiles(previous.files, files) : files,
        });
    } catch (error) {
      if (!isCurrent()) return;
      setResult({ key, status: 'error', message: error instanceof Error ? error.message : t('diffView.state.failedToLoadDiff') });
    }
  }, [changeRequestTerm, directory, enabled, key, prCache, pushScope, t]);
  readRef.current = read;
  const refresh = useCallback(() => read(true), [read]);

  useEffect(() => {
    void read(false);
    return () => { generation.current += 1; };
  }, [read, revision, pushRevision]);

  const current = result?.key === key ? result : null;
  const files = current?.status === 'ready' ? current.files : null;
  const filesByPath = useMemo(() => new Map((files ?? []).map((file) => [file.path, file])), [files]);
  const fetchDiff = useCallback(async (filePath: string, contextLines = 3): Promise<GitDiffResponse> => {
    const { key: targetKey, source: target, enabled: active } = sourceRef.current;
    const file = filesByPath.get(filePath);
    if (!directory || targetKey !== key || !target || !file || !enabled || !active) throw new Error(t('diffView.state.failedToLoadDiff'));
    if (target.kind === 'pr') {
      if (file.patch === undefined) throw new Error(t('diffView.state.failedToLoadDiff'));
      return { diff: file.patch };
    }
    return target.kind === 'branch'
      ? getGitRangeDiff(directory, { base: target.baseRef, head: target.headRef, path: filePath, previousPath: file.previousPath, contextLines, includeWorkingTree: true })
      : getGitCommitDiff(directory, { hash: target.hash, path: filePath, previousPath: file.previousPath, contextLines });
  }, [directory, enabled, filesByPath, key, t]);

  const fetchFullFile = useCallback(async (filePath: string): Promise<{ original: string; modified: string }> => {
    const { key: targetKey, source: target, enabled: active, readContext: context } = sourceRef.current;
    const file = filesByPath.get(filePath);
    if (!directory || targetKey !== key || target?.kind !== 'pr' || !context || !file || !enabled || !active) throw new Error(t('diffView.state.failedToLoadDiff'));
    return fetchPullRequestFile(directory, target, context, { path: file.path, previousPath: file.previousPath, status: file.status });
  }, [directory, enabled, filesByPath, key, t]);

  const fetchVersions = useCallback(async (filePath: string): Promise<{ original: string; modified: string }> => {
    const { key: targetKey, source: target, enabled: active, readContext: context } = sourceRef.current;
    const file = filesByPath.get(filePath);
    if (!directory || targetKey !== key || !target || !file || !enabled || !active) throw new Error(t('diffView.state.failedToLoadDiff'));
    if (target.kind === 'commit') return getCommitFileDiff(directory, target.hash, filePath, true, file.previousPath);
    if (target.kind === 'branch') return getGitRangeFileVersions(directory, { base: target.baseRef, head: target.headRef, path: filePath, previousPath: file.previousPath, includeWorkingTree: true });
    if (!context) throw new Error(t('diffView.state.failedToLoadDiff'));
    const versions = await fetchPullRequestFile(directory, target, context, { path: file.path, previousPath: file.previousPath, status: file.status, binary: true });
    if (isImageFile(filePath) && !isPatchOfVersions(file.patch ?? '', versions)) throw new Error(t('diffView.state.failedToLoadDiff'));
    return versions;
  }, [directory, enabled, filesByPath, key, t]);

  return {
    key,
    revision: current?.status === 'ready' ? current.revision : 0,
    files,
    loading: Boolean(enabled && key && (!current || current.status === 'loading' || (current.status === 'ready' && current.refreshing))),
    error: current?.status === 'error' ? current.message : null,
    refresh,
    fetchDiff,
    fetchFullFile,
    fetchVersions,
  };
}
