import { create } from "zustand"
import type { GlobalState } from "./types"
import { INITIAL_GLOBAL_STATE } from "./types"
import type { Project } from "@/lib/opencode/model"

const byId = (left: Project, right: Project) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

export const usableProjects = (listed: readonly Project[]): Project[] => (
  listed.filter((project) => project.worktree && !project.worktree.includes("opencode-test")).sort(byId)
)

const keepSameProjects = (state: GlobalState, patch: Partial<GlobalState>): Partial<GlobalState> => (
  patch.projects && JSON.stringify(patch.projects) === JSON.stringify(state.projects)
    ? { ...patch, projects: state.projects }
    : patch
)

type GlobalSyncStore = GlobalState & {
  actions: {
    set: (patch: Partial<GlobalState>) => void
    reset: () => void
  }
}

export const useGlobalSyncStore = create<GlobalSyncStore>()((set) => ({
  ...INITIAL_GLOBAL_STATE,
  actions: {
    set: (patch) => set((state) => keepSameProjects(state, patch)),
    reset: () => set(INITIAL_GLOBAL_STATE),
  },
}))
