import { normalizePath } from '@/lib/pathNormalization';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import type { ParallelRunPlan } from '@/stores/ui/types';
import { useSessionUIStore } from '@/sync/session-ui-store';

type ParallelComposerOptions = {
  project?: { id: string; path: string };
  isolate?: boolean;
  plan?: ParallelRunPlan;
};

export function openParallelComposer(prompt = '', options: ParallelComposerOptions = {}): void {
  const projects = useProjectsStore.getState();
  const wanted = options.project;
  const wantedPath = wanted ? normalizePath(wanted.path) : null;
  const project = (wanted && projects.projects.find((entry) => entry.id === wanted.id || (wantedPath !== null && normalizePath(entry.path) === wantedPath)))
    ?? projects.projects.find((entry) => entry.id === projects.activeProjectId)
    ?? projects.projects[0];
  guardGuestPageLeave(() => {
    useUIStore.getState().closeMainSurfaces();
    useSessionUIStore.getState().openNewSessionDraft(project
      ? { target: 'project', selectedProjectId: project.id, directoryOverride: project.path }
      : { target: 'project' });
    useUIStore.getState().requestParallelComposer(prompt, { isolate: options.isolate === true, plan: options.plan });
  });
}
