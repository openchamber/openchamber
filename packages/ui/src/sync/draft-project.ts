import { machineCheckoutAt, machineProjectAt } from "@/lib/locations/machineProjectAt"
import { isDirectoryOffline } from "@/lib/locations/liveness"
import { nodeIdOfLocation } from "@/lib/locations/location"
import { nodeMarkOf, useNodesStore } from "@/lib/locations/nodes-store"
import { normalizePath } from "@/lib/pathNormalization"
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution"
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore"
import { isSplitByComputer, useSessionDisplayStore } from "@/stores/useSessionDisplayStore"
import type { ProjectEntry } from "@/lib/api/types"
import type { WorktreeMetadata } from "@/types/worktree"

export const resolveDraftProjectForDirectory = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  directory: string | null,
) => resolveProjectForSessionDirectory(projects, availableWorktreesByProject, directory) ?? machineProjectAt(directory)

type LastUsedMachineArgs = {
  project: { id: string; path: string } | null
  directoryOverride: string | null
  lastTarget: { projectId: string | null; directory: string | null } | null
  openSession: { directory: string | null; project: ProjectEntry | null } | null
  keepsDraft: (directory: string) => boolean
}

type LastUsedMachine =
  | { kind: "machine"; directory: string }
  | { kind: "local" }
  | { kind: "unread" }

const LOCAL: LastUsedMachine = { kind: "local" }

const areMachinesHidden = (): boolean => {
  const policy = useEnterprisePolicyStore.getState()
  return !useSessionDisplayStore.getState().showOtherMachines || (policy.status === "known" && !policy.remoteMachines)
}

const isCheckoutUnread = (directory: string, checkout: string | null, projectRoot: string): boolean => {
  const { loaded, nodes } = useNodesStore.getState()
  if (!loaded) return true
  const mark = nodeMarkOf(nodes, directory)
  if (!mark) return false
  if (mark.projectsKnown === false || mark.hubProjectsUnread === true || mark.hubProjectsUnread?.includes(projectRoot)) return true
  return mark.projects.some((project) => project.identityUnread === true && normalizePath(project.directory) === checkout)
}

export const resolveLastUsedMachine = ({ project, directoryOverride, lastTarget, openSession, keepsDraft }: LastUsedMachineArgs): LastUsedMachine => {
  const openProject = openSession?.project ?? machineProjectAt(openSession?.directory ?? null)
  const remembered = (openProject && openProject.id === project?.id ? openSession?.directory : lastTarget?.directory) ?? null
  if (!project || !directoryOverride || !remembered) return LOCAL
  if (areMachinesHidden() || isSplitByComputer(useSessionDisplayStore.getState())) return LOCAL
  if (nodeIdOfLocation(directoryOverride) !== null || directoryOverride !== normalizePath(project.path)) return LOCAL
  if (nodeIdOfLocation(remembered) === null || isDirectoryOffline(remembered) || !keepsDraft(remembered)) return LOCAL
  const found = machineCheckoutAt(remembered)
  if (found?.project.id === project.id) return { kind: "machine", directory: found.checkout }
  return lastTarget?.projectId === project.id && isCheckoutUnread(remembered, found?.checkout ?? null, directoryOverride) ? { kind: "unread" } : LOCAL
}
