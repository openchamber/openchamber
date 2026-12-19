import { PROJECT_ICONS, resolveProjectColor } from "@/lib/projectGlyphs";
import { normalizePath } from "@/lib/pathNormalization";
import { spacesOfProject, useSpacesJourneyRead } from "@/lib/spaces/spaces-store";
import { useRemovingWorktreePaths } from "@/lib/worktrees/worktreeRemovalState";
import { useGitStore } from "@/stores/useGitStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { useHook } from "../../state/hooks/use-hook";
import { MobileProjectEditSurface } from "../../ui/mobile-project-edit-surface";
import type { MobileEditableProject, ProjectIconChoice } from "../../ui/mobile-project-edit-surface";
import { MobileDeleteWorktreeHost } from "../mobile-shell/delete-worktree";

const ICONS: readonly ProjectIconChoice[] = PROJECT_ICONS.map(({ key, Icon, label }) => ({ key, name: Icon, label }));

function useEditedProject(project: MobileEditableProject | null) {
  const iconImage = useProjectsStore((state) => state.projects.find((entry) => entry.id === project?.id)?.iconImage ?? null);
  const path = normalizePath(project?.path);
  const isGitRepo = useGitStore((state) => (path ? state.directories.get(path)?.isGitRepo : undefined));
  const isolatedSpacesEnabled = useUIStore((state) => state.isolatedSpacesEnabled);
  const { journey } = useSpacesJourneyRead();
  return {
    image: iconImage ? { source: null } : null,
    isGitRepo,
    isolatedSpacesEnabled,
    spaces: journey && path ? spacesOfProject(journey, path) : null,
    removing: useRemovingWorktreePaths(),
  };
}

export function MobileProjectEditHost(props: { project: MobileEditableProject; onClose: () => void; testID?: string }) {
  const edited = useHook(() => useEditedProject(props.project));
  return (
    <MobileProjectEditSurface
      testID={props.testID}
      open
      project={props.project}
      onClose={props.onClose}
      updateProjectMeta={(id, meta) => useProjectsStore.getState().updateProjectMeta(id, meta)}
      discoverProjectIcon={(id, options) => useProjectsStore.getState().discoverProjectIcon(id, options)}
      removeProjectIcon={(id) => useProjectsStore.getState().removeProjectIcon(id)}
      projectIconImage={edited().image}
      projectIcons={ICONS}
      resolvedProjectColor={resolveProjectColor(props.project.color)}
      isGitRepo={edited().isGitRepo}
      isolatedSpacesEnabled={edited().isolatedSpacesEnabled}
      projectSpaces={edited().spaces}
      removingWorktreePaths={edited().removing}
      renderDeleteWorktree={(worktree, onClose) => (
        <MobileDeleteWorktreeHost project={{ id: props.project.id, path: props.project.path }} worktree={worktree} onClose={onClose} />
      )}
    />
  );
}
