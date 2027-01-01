import { useSessionSidebarSections } from '../projects/useSessionSidebarSections';
import { useVisibleWorktreeSections } from './useVisibleWorktreeSections';

export const useSidebarSections = (
  sessionsByScope: ReadonlyMap<string, ReadonlySet<string>>,
  args: Parameters<typeof useSessionSidebarSections>[0],
): ReturnType<typeof useSessionSidebarSections> => {
  const { projectSections, flatSectionsForRender } = useSessionSidebarSections(args);
  return { projectSections: useVisibleWorktreeSections(projectSections, sessionsByScope), flatSectionsForRender };
};
