import { machineProjectAt } from "@/lib/locations/machineProjectAt"
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution"
import type { ProjectEntry } from "@/lib/api/types"
import type { WorktreeMetadata } from "@/types/worktree"

export const resolveDraftProjectForDirectory = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  directory: string | null,
) => resolveProjectForSessionDirectory(projects, availableWorktreesByProject, directory) ?? machineProjectAt(directory)
