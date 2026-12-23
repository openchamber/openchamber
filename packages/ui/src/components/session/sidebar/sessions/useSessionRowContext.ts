import React from 'react';
import type { SessionSidebarRenderContext } from '../sessionSidebarRowModel';
import type { SessionNode } from '../types';
import { formatProjectLabel, namedBranch, normalizePath } from '../utils';
import { checkoutRootOfChild } from '../worktreeIndex';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useGitBranchLabel } from '@/stores/useGitStore';
import { formatDirectoryName } from '@/lib/utils';
import { resolveTooltipBranchLabel } from './sessionNodeItemUtils';
import type { SecondaryMeta } from './sessionNodeItemProps';
import { useSessionRowGuestMarks } from './useRowGuestMarks';
import { useSessionRefLines } from './useSessionRefLines';
import { useMachineBranch } from '@/hooks/useMachineBranch';

type SessionRowContextInput = {
  node: SessionNode;
  projectId: string | null | undefined;
  secondaryMeta: SecondaryMeta | null | undefined;
  renderContext: SessionSidebarRenderContext;
  archivedBucket: boolean;
  isVSCode: boolean;
  sessionDirectory: string | null;
  sessionProjectId: string | null | undefined;
  projectRootDirectory: string | null;
};

export function useSessionRowContext({
  node,
  projectId,
  secondaryMeta,
  renderContext,
  archivedBucket,
  isVSCode,
  sessionDirectory,
  sessionProjectId,
  projectRootDirectory,
}: SessionRowContextInput) {
  const session = node.session;
  const projectLabelFromStore = useProjectsStore(
    React.useCallback((state) => {
      if (secondaryMeta?.projectLabel || !sessionProjectId) return null;
      const project = state.projects.find((entry) => entry.id === sessionProjectId);
      if (!project) return null;
      return project.label?.trim() || formatDirectoryName(normalizePath(project.path) ?? project.path, null) || project.path;
    }, [sessionProjectId, secondaryMeta?.projectLabel]),
  );
  const timelineProject = useProjectsStore(
    React.useCallback((state) => {
      if (renderContext !== 'timeline-mixed' || !projectId) return null;
      return state.projects.find((entry) => entry.id === projectId) ?? null;
    }, [renderContext, projectId]),
  );
  const tooltipProjectLabel = secondaryMeta?.projectLabel
    ?? (projectLabelFromStore ? formatProjectLabel(projectLabelFromStore) : null);
  const branchPlace = secondaryMeta?.place ?? null;
  const machineBranch = useMachineBranch(branchPlace === 'machine' ? sessionDirectory : null);
  const worktreePath = normalizePath(node.worktree?.path ?? null);
  const readsLiveBranch = !branchPlace && Boolean(session.parentID || (worktreePath && !secondaryMeta));
  const liveSessionBranch = useGitBranchLabel(readsLiveBranch ? sessionDirectory : null);
  const checkoutRoot = worktreePath ?? checkoutRootOfChild(session, sessionDirectory, projectRootDirectory);
  const liveCheckoutBranch = useGitBranchLabel(
    readsLiveBranch && checkoutRoot !== sessionDirectory ? checkoutRoot : null,
  );
  const liveBranch = liveSessionBranch || liveCheckoutBranch;
  const storedBranch = resolveTooltipBranchLabel(secondaryMeta, node.worktree?.branch ?? null);
  const tooltipBranchLabel = branchPlace === 'machine'
    ? machineBranch ?? storedBranch
    : readsLiveBranch ? namedBranch(liveBranch || storedBranch) : storedBranch;
  const machineName = branchPlace === 'machine' ? secondaryMeta?.machineName ?? null : null;
  const { refLines, branchPrIconColor } = useSessionRefLines(session, node.worktree, isVSCode);
  const primaryRef = refLines[0] ?? null;
  const moreRefCount = Math.max(0, refLines.length - 1);
  const guestMarks = useSessionRowGuestMarks({
    shown: !isVSCode,
    sessionId: session.id,
    directory: sessionDirectory,
    projectId: sessionProjectId ?? null,
    projectRoot: projectRootDirectory,
    worktree: node.worktree,
    inProjectTree: renderContext === 'project' && !archivedBucket,
    metaBranch: branchPlace ? null : secondaryMeta?.branchLabel ?? null,
  });
  return {
    timelineProject,
    tooltipProjectLabel,
    tooltipBranchLabel,
    branchPlace,
    machineName,
    refLines,
    branchPrIconColor,
    primaryRef,
    moreRefCount,
    guestMarks,
  };
}
