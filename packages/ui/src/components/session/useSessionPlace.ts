import React from 'react';

import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { normalizePath } from '@/lib/pathNormalization';
import { findWorktreeHoldingDirectory } from '@/lib/worktrees/worktreePaths';
import { useGitBranchLabel, useGitStore } from '@/stores/useGitStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionWorktreeStore } from '@/sync/session-worktree-store';
import { useSessionProjectLabel } from './useSessionProjectLabel';

type PlacedSession = {
  directory?: string | null;
  worktreeMetadata?: { path?: string | null; branch?: string | null; projectDirectory?: string | null } | null;
};

const compactPath = (value: string): string => {
  if (!value) return '';
  const home = typeof window !== 'undefined' ? window.__OPENCHAMBER_HOME__ : '';
  if (home && value === home) return '~';
  if (home && value.startsWith(`${home}/`)) return `~/${value.slice(home.length + 1)}`;
  const segments = value.split('/').filter(Boolean);
  if (segments.length <= 3) return value;
  return `.../${segments.slice(-3).join('/')}`;
};

type SessionPlace = {
  openDirectory: string;
  projectLabel: string | null;
  branchLabel: string | null;
};

export const useSessionPlace = ({ sessionId, session, fallbackDirectory, chatContext, activeProjectFallback = true }: {
  sessionId: string | null;
  session: PlacedSession | null | undefined;
  fallbackDirectory: string;
  chatContext: boolean;
  activeProjectFallback?: boolean;
}): SessionPlace => {
  const projects = useProjectsStore((state) => state.projects);
  const activeProject = useProjectsStore((state) => state.getActiveProject());
  const runtimeApis = useRuntimeAPIs();
  const ensureGitStatus = useGitStore((state) => state.ensureStatus);
  const worktreePath = useSessionUIStore((state) => sessionId ? state.worktreeMetadata.get(sessionId)?.path ?? '' : '');
  const worktreeMetadataBranch = useSessionUIStore((state) => sessionId ? state.worktreeMetadata.get(sessionId)?.branch?.trim() ?? null : null);
  const worktreeAttachment = useSessionWorktreeStore((state) => sessionId ? state.getAttachment(sessionId) : undefined);
  const sessionWorktreeMetadata = session?.worktreeMetadata ?? null;

  const sessionDirectory = normalizePath(session?.directory ?? null);
  const worktreeDirectory = normalizePath(worktreePath || sessionWorktreeMetadata?.path || worktreeAttachment?.cwd || worktreeAttachment?.worktreeRoot || '');
  const openDirectory = worktreeDirectory || sessionDirectory || normalizePath(fallbackDirectory) || '';
  const catalogWorktreeBranch = useSessionUIStore((state) => {
    const candidateDirectory = normalizePath(worktreeDirectory || sessionDirectory || '');
    if (!candidateDirectory) return null;
    for (const worktrees of state.availableWorktreesByProject.values()) {
      const branch = findWorktreeHoldingDirectory(worktrees, candidateDirectory)?.branch?.trim();
      if (branch) return branch;
    }
    return null;
  });
  React.useEffect(() => {
    if (!openDirectory || chatContext) return;
    void ensureGitStatus(openDirectory, runtimeApis.git).catch(() => {});
  }, [chatContext, ensureGitStatus, openDirectory, runtimeApis.git]);

  const pathMatchedProject = React.useMemo(() => {
    const projectDirectory = normalizePath(sessionWorktreeMetadata?.projectDirectory ?? worktreeAttachment?.worktreeRoot ?? null);
    const candidateDirectory = projectDirectory || openDirectory;
    if (!candidateDirectory) return null;
    return projects
      .map((entry) => ({ ...entry, normalizedPath: normalizePath(entry.path) }))
      .filter((entry) => entry.normalizedPath && (entry.normalizedPath === candidateDirectory || candidateDirectory.startsWith(`${entry.normalizedPath}/`)))
      .sort((left, right) => right.path.length - left.path.length)[0] ?? null;
  }, [openDirectory, projects, sessionWorktreeMetadata?.projectDirectory, worktreeAttachment?.worktreeRoot]);
  const resolvedProjectLabel = useSessionProjectLabel(sessionId, sessionDirectory || openDirectory || null);
  const projectLabel = React.useMemo(() => {
    if (chatContext) return null;
    if (resolvedProjectLabel) return resolvedProjectLabel;
    const project = pathMatchedProject ?? (activeProjectFallback ? activeProject : null);
    if (!project) return compactPath(openDirectory) || 'OpenChamber';
    const label = project.label?.trim();
    if (label) return label;
    return project.path.split(/[\\/]/).filter(Boolean).at(-1) ?? project.path;
  }, [activeProject, activeProjectFallback, chatContext, openDirectory, pathMatchedProject, resolvedProjectLabel]);
  const gitBranchForDirectory = useGitBranchLabel(openDirectory || null);
  const rawBranchLabel = gitBranchForDirectory || worktreeMetadataBranch || sessionWorktreeMetadata?.branch?.trim() || worktreeAttachment?.branch?.trim() || catalogWorktreeBranch;
  const branchLabel = rawBranchLabel && rawBranchLabel !== 'HEAD' ? rawBranchLabel : null;

  return { openDirectory, projectLabel, branchLabel };
};
