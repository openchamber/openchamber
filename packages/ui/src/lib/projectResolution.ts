import type { ProjectEntry } from "@/lib/api/types";
import type { WorktreeMetadata } from "@/types/worktree";

import { resolveSessionProject } from "./sessionProjectResolution";
import { spaceProjectDirectoryOf } from "@/lib/spaces/spaces-store";

export { normalizeProjectPath, resolveProjectForDirectory } from "./sessionProjectResolution";

export const resolveProjectForSessionDirectory = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  directory: string | null,
  spaceProjectDirectory: string | null = spaceProjectDirectoryOf(directory),
): ProjectEntry | null => resolveSessionProject(projects, availableWorktreesByProject, directory, spaceProjectDirectory);
