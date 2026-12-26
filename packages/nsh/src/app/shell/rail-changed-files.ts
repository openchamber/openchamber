import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useProjectRepositories } from "@/hooks/useProjectRepositories";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { countChangedFiles } from "@/lib/projectRepositories";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { useUIStore } from "@/stores/useUIStore";

export function useRailChangedFiles(): number {
  const effectiveDirectory = useEffectiveDirectory();
  const root = panelContentDirectory(useDraftRemoteTarget(), effectiveDirectory ?? null);
  const visible = useUIStore((state) => !state.workStatusPanelVisible && !state.contextRailHiddenSurfaces.includes("git"));
  const shown = visible && Boolean(effectiveDirectory);
  const repositories = useProjectRepositories(root, { visible: shown, background: true });
  return shown ? countChangedFiles(repositories) : 0;
}
