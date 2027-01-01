import { useEffect, useMemo, useRef, useState } from 'react';
import { comparisonBaseBranchName, resolveBranchComparisonBase, resolveBranchComparisonChain, resolveRecordedBaseRef, type BranchComparisonBaseSource, type BranchComparisonChainCandidate } from '@/components/views/git/baseBranch';
import type { GitBranch } from '@/lib/api/types';
import { getBranchBase } from '@/lib/gitApi';
import type { useRepositoryBinding } from '@/lib/source-control/repository-binding';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { SourceControlReadContext } from '@/lib/source-control/types';
import { gitBaseBranchEntryKey, useGitBaseBranchStore } from '@/stores/useGitBaseBranchStore';
import { getFreshestSourceControlStatusForBranch, useGitHubPrStatusStore } from '@/stores/useGitHubPrStatusStore';
import { useGitStore } from '@/stores/useGitStore';

export interface BranchComparisonRepository {
  branches: GitBranch | null;
  remoteNames: ReadonlySet<string>;
  primaryRemote: string | null | undefined;
  readContext: SourceControlReadContext | null;
  allowChosenHeadRemoteCopy?: boolean;
}

export function useBranchComparisonBase(
  directory: string | null,
  branch: string | null,
  enabled: boolean,
  repository: BranchComparisonRepository,
  shownBase?: string | null,
) {
  const { branches, remoteNames, primaryRemote, readContext, allowChosenHeadRemoteCopy } = repository;
  const runtimeKey = useGitStore((state) => state.runtimeKey);
  const statusFetchedAt = useGitStore((state) => enabled && directory
    ? state.directories.get(directory)?.lastStatusFetch ?? 0
    : 0);
  const key = JSON.stringify([runtimeKey, directory, branch]);
  const overrideKey = directory && branch ? gitBaseBranchEntryKey(directory, branch) : null;
  const override = useGitBaseBranchStore((state) => overrideKey ? state.overrides[overrideKey] ?? null : null);
  const branchStatus = useGitHubPrStatusStore((state) => readContext && branch
    ? getFreshestSourceControlStatusForBranch(state.entries, readContext, branch) : null);
  const pullRequest = branchStatus?.changeRequest ?? branchStatus?.pr ?? null;
  const pullRequestBase = pullRequest?.state === 'open' ? pullRequest.base : null;
  const [detected, setDetected] = useState<{ key: string; base: string | null; candidates: NonNullable<Awaited<ReturnType<typeof getBranchBase>>['candidates']>; detailed: boolean } | null>(null);
  const [chainRequested, setChainRequested] = useState<string | null>(null);
  const chainActive = chainRequested === key;
  const detectedRef = useRef(detected);
  detectedRef.current = detected;

  useEffect(() => {
    if (!enabled || !directory || !branch) return;
    const current = detectedRef.current;
    const includeCandidates = chainActive && !(current?.key === key && current.detailed);
    let cancelled = false;
    const requestRuntime = getRuntimeKey();
    getBranchBase(directory, branch, includeCandidates ? { includeCandidates: true } : undefined)
      .then(({ base, candidates }) => {
        if (cancelled || getRuntimeKey() !== requestRuntime) return;
        setDetected((previous) => {
          const sameKey = previous?.key === key;
          const nextCandidates = includeCandidates ? candidates ?? [] : sameKey ? previous.candidates : [];
          const nextDetailed = includeCandidates || (sameKey && previous.detailed);
          if (sameKey && previous.base === base && previous.detailed === nextDetailed
            && previous.candidates.length === nextCandidates.length
            && nextCandidates.every((candidate, index) => previous.candidates[index]?.base === candidate.base && previous.candidates[index]?.source === candidate.source)) {
            return previous;
          }
          return { key, base, candidates: [...nextCandidates], detailed: nextDetailed };
        });
      })
      .catch(() => {
        if (cancelled || getRuntimeKey() !== requestRuntime) return;
        setDetected((previous) => previous?.key === key ? previous : { key, base: null, candidates: [], detailed: false });
      });
    return () => { cancelled = true; };
  }, [branch, chainActive, directory, enabled, key, statusFetchedAt]);

  const requestChain = useMemo(() => (() => setChainRequested((previous) => previous === key ? previous : key)), [key]);

  const detectedSettled = detected?.key === key;
  const createdFrom = detectedSettled ? detected.base : null;
  const detectedCandidates = useMemo(() => (detectedSettled ? detected.candidates : []), [detected, detectedSettled]);
  const options = useMemo(() => {
    if (!branch || !branches) return null;
    const all = branches.all ?? [];
    return {
      localBranches: all.filter((name) => !name.startsWith('remotes/')),
      remoteBranches: all.filter((name) => name.startsWith('remotes/')).map((name) => name.slice('remotes/'.length)),
      remoteNames,
      primaryRemote,
      headBranch: branch,
      allowChosenHeadRemoteCopy,
    };
  }, [allowChosenHeadRemoteCopy, branch, branches, primaryRemote, remoteNames]);
  const resolution = useMemo(() => {
    if (!branch || !branches || !options) return null;
    if (shownBase) {
      const ref = resolveRecordedBaseRef(shownBase, { localBranches: options.localBranches, remoteBranches: options.remoteBranches, headBranch: branch });
      return ref ? { ref, source: 'chosen' as const } : null;
    }
    return resolveBranchComparisonBase({
      chosen: override,
      pullRequest: pullRequestBase,
      createdFrom,
      defaultBranch: detectedSettled && primaryRemote ? branches.defaultBranches?.[primaryRemote] ?? null : null,
    }, options);
  }, [branch, branches, createdFrom, detectedSettled, options, override, primaryRemote, pullRequestBase, shownBase]);
  const chain = useMemo<BranchComparisonChainCandidate[]>(() => {
    if (!branch || !branches || !options) return [];
    if (shownBase) {
      const ref = resolveRecordedBaseRef(shownBase, { localBranches: options.localBranches, remoteBranches: options.remoteBranches, headBranch: branch });
      return ref ? [{ ref, source: 'chosen' }] : [];
    }
    return resolveBranchComparisonChain({
      chosen: override,
      pullRequest: pullRequestBase,
      detected: detectedCandidates,
      defaultBranch: detectedSettled && primaryRemote ? branches.defaultBranches?.[primaryRemote] ?? null : null,
    }, options);
  }, [branch, branches, detectedCandidates, detectedSettled, options, override, primaryRemote, pullRequestBase, shownBase]);

  const source: BranchComparisonBaseSource | null = resolution?.source ?? null;
  return {
    base: resolution?.ref ?? null,
    source,
    chain,
    requestChain,
    resolved: Boolean(resolution) || (detectedSettled && branches !== null),
    revision: JSON.stringify([runtimeKey, statusFetchedAt]),
    shownBaseMissing: Boolean(shownBase && branch && branches && !resolution),
  };
}

export function useBranchPullRequestBase(
  directory: string | null,
  branch: string | null,
  enabled: boolean,
  binding: Pick<ReturnType<typeof useRepositoryBinding>, 'contexts' | 'read'>,
  branches: GitBranch | null,
  fallback: string,
): string {
  const primaryRemote = binding.contexts[0]?.primaryRemote;
  const remoteNames = useMemo(
    () => new Set(binding.read?.repository.remotes.map((remote) => remote.name) ?? []),
    [binding.read],
  );
  const { base, source } = useBranchComparisonBase(directory, branch, enabled, {
    branches, remoteNames, primaryRemote, readContext: binding.contexts[0] ?? null, allowChosenHeadRemoteCopy: false,
  });
  return base && source && source !== 'default' ? comparisonBaseBranchName(base, primaryRemote) : fallback;
}
