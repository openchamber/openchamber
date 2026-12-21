import { useMemo } from 'react';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { createProjectIdFromPath } from '@/lib/projectId';
import { useProjectsStore } from '@/stores/useProjectsStore';
import type { useWorktreeArchivesByProject } from '@/lib/worktrees/worktreeArchive';

export function archivedSessionRoots(archives: ReturnType<typeof useWorktreeArchivesByProject>) {
  const roots = new Map<string, string>();
  for (const [root, entry] of archives) {
    for (const archive of entry.archives) for (const id of archive.sessionIds) roots.set(id, root);
  }
  return roots;
}

export function useArchiveProjects() {
  const local = useProjectsStore((state) => state.projects);
  const machines = useNodesStore((state) => state.nodes);
  return useMemo<typeof local>(() => [...local, ...Array.from(machines.values()).flatMap((machine) =>
    machine.projects.map((project) => ({
      id: createProjectIdFromPath(project.directory), path: project.directory, label: `${project.name} · ${machine.name}`,
    })))], [local, machines]);
}
