import React from 'react';

import { CHAT_DRAFT_PROJECT_ID, getChatsRoot, getChatsRootFromDirectory } from '@/lib/chatDirectories';
import { traitsOf } from '@/lib/locations/traits';
import { normalizePath } from '@/lib/pathNormalization';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import { useChatsRoot } from '@/hooks/useChatsRoot';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { WorktreeMetadata } from '@/types/worktree';
import type { ProjectEntry } from '@/lib/api/types';

interface ProjectContextOwnerInput {
  projects: ProjectEntry[];
  worktreesByProject: Map<string, WorktreeMetadata[]>;
  directory: string | null;
  activeProjectId: string | null;
  chatDraftOpen: boolean;
  chatDraftTarget: 'chat' | 'project';
  chatsRoot: string | null;
}

export const resolveProjectContextOwner = ({
  projects,
  worktreesByProject,
  directory,
  activeProjectId,
  chatDraftOpen,
  chatDraftTarget,
  chatsRoot: knownChatsRoot,
}: ProjectContextOwnerInput): ProjectRef | null => {
  const chatsRoot = getChatsRootFromDirectory(directory) ?? knownChatsRoot;
  const normalizedDirectory = normalizePath(directory);
  const normalizedChatsRoot = normalizePath(chatsRoot);
  const insideChatsRoot = Boolean(normalizedDirectory && normalizedChatsRoot && (
    normalizedDirectory === normalizedChatsRoot || normalizedDirectory.startsWith(`${normalizedChatsRoot}/`)
  ));
  const ownsChats = insideChatsRoot || (!normalizedDirectory && chatDraftOpen && chatDraftTarget === 'chat');

  if (ownsChats && chatsRoot) {
    return { id: CHAT_DRAFT_PROJECT_ID, path: chatsRoot };
  }

  if (traitsOf(directory).foreignDisk) return null;

  const sessionProject = resolveProjectForSessionDirectory(projects, worktreesByProject, directory);
  if (sessionProject) {
    return { id: sessionProject.id, path: sessionProject.path };
  }

  if (normalizedDirectory) {
    return null;
  }

  const activeProject = projects.find((project) => project.id === activeProjectId) ?? null;
  return activeProject ? { id: activeProject.id, path: activeProject.path } : null;
};

export const resolvePlanRequestOwner = (directory: string | null, projectId: string): ProjectRef | null => {
  const { projects } = useProjectsStore.getState();
  const owner = resolveProjectContextOwner({
    projects,
    worktreesByProject: useSessionUIStore.getState().availableWorktreesByProject,
    directory,
    activeProjectId: null,
    chatDraftOpen: false,
    chatDraftTarget: 'project',
    chatsRoot: getChatsRoot(),
  });
  if (owner && resolveProjectContextId(owner) === projectId) return owner;
  const registered = projects.find((project) => resolveProjectContextId(project) === projectId);
  return registered ? { id: registered.id, path: registered.path } : null;
};

export const useProjectContextOwner = (directory: string | null): ProjectRef | null => {
  const projects = useProjectsStore((state) => state.projects);
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const chatsRoot = useChatsRoot();
  const worktreesByProject = useSessionUIStore((state) => state.availableWorktreesByProject);
  const chatDraftOpen = useSessionUIStore((state) => state.newSessionDraft.open);
  const chatDraftTarget = useSessionUIStore((state) => state.newSessionDraft.target);

  return React.useMemo(() => resolveProjectContextOwner({
    projects,
    worktreesByProject,
    directory,
    activeProjectId,
    chatDraftOpen,
    chatDraftTarget,
    chatsRoot,
  }), [
    activeProjectId,
    chatDraftOpen,
    chatDraftTarget,
    chatsRoot,
    directory,
    projects,
    worktreesByProject,
  ]);
};
