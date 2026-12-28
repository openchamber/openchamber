import { directoryKeyOn, locationOf } from "@/lib/locations/location"
import type { FormRequest, Project } from "@/lib/opencode/model"
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client"
import { retry } from "./retry"
import { usableProjects } from "./global-sync-store"
import type { GlobalState, State } from "./types"
import { runtimeFetch } from "../lib/runtime-fetch"
import { emitSyncConfigChanged } from "./sync-refs"
import { warmChatsRootDirectory } from "../lib/chatDirectories"
import { runBackgroundNetworkTask } from "../lib/background-network"
import { refreshBackgroundShells } from "./background-shells"
import {
  readDirectoryStatusSnapshot,
  selectHeldSessionStatuses,
  readDirectoryFormSnapshot,
  readDirectoryPermissionSnapshot,
  type DirectoryRecoverySource,
} from "./directory-recovery-snapshots"
import { detachedChildDirectory, detachedChildren, heldDetachedRequests } from "./detached-child"
import { noteQuestionFormSnapshot } from "./recoverable-questions"
import { watchListedForms } from "./global-blocking-requests"
import { readDirectoryWindowChildren } from "./session-lineage-loader"
import { hasKnownCost } from "@/components/chat/work-status/subagentCost"
import { streamGapRevision } from "./stream-gap"

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function projectID(directory: string, projects: Project[]) {
  return projects.find(
    (project) => project.worktree === directory || project.sandboxes?.includes(directory),
  )?.id
}


export async function bootstrapGlobal(set: (patch: Partial<GlobalState>) => void) {
  const results = await Promise.allSettled([
    warmChatsRootDirectory(),
    retry(async () => {
      const [location, home] = await Promise.all([opencodeClient.getLocation(), opencodeClient.getFilesystemHome()])
      set({ path: { directory: location.directory, worktree: location.project.directory, home: home ?? "" } })
    }),
    retry(() => opencodeClient.getConfig().then((config) => set({ config }))),
    retry(() =>
      opencodeClient.listProjects().then((data) => {
        set({ projects: usableProjects(data) })
      }),
    ),
  ])

  const errors = results
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((r) => r.reason)
  if (errors.length) {
    console.error("[bootstrap] global bootstrap failed", errors[0])
  }

  if (errors.length === results.length) {
    let message = errors[0] instanceof Error ? errors[0].message : String(errors[0])
    try {
      const healthRes = await runtimeFetch("/health", { signal: AbortSignal.timeout(4000) })
      if (healthRes.ok) {
        const health = await healthRes.json()
        if (health.lastOpenCodeError) {
          message = health.lastOpenCodeError
        } else if (!health.openCodeRunning) {
          message = "OpenCode process is not running"
        }
      }
    } catch {
      // health endpoint itself unreachable — use the original error
    }
    set({ ready: true, error: { type: "init", message } })
  } else {
    set({ ready: true, error: undefined })
  }
}


type DirectoryBootstrapInput = {
  directory: string
  store: DirectoryRecoverySource
  set: (patch: Partial<State>) => void
  isStale?: () => boolean
  global: {
    config: State["config"]
    projects: Project[]
    path: GlobalState["path"]
  }
  loadSessions: (directory: string) => Promise<void> | void
}

type BootstrapResult = "complete" | "failed" | "stale"

export function bootstrapDirectory(input: DirectoryBootstrapInput) {
  const sessions = (async (): Promise<BootstrapResult> => {
    if (input.isStale?.()) return "stale"
    try {
      await input.loadSessions(input.directory)
      return input.isStale?.() ? "stale" : "complete"
    } catch (error) {
      if (input.isStale?.()) return "stale"
      console.error(`[bootstrap] session load failed for ${input.directory}`, error)
      return "failed"
    }
  })()
  const environment = initializeDirectory(input, sessions)
  return { sessions, environment }
}

async function initializeDirectory(input: DirectoryBootstrapInput, sessions: Promise<BootstrapResult>): Promise<BootstrapResult> {
  const { directory, store, set, global: g } = input
  const read = <T>(request: () => Promise<T>, priority?: "active-session") => retry(() => runBackgroundNetworkTask(() => {
    if (input.isStale?.()) throw new Error("Directory initialization superseded")
    return request()
  }, priority))
  const commit = (patch: Partial<State>): boolean => {
    if (input.isStale?.()) return false
    set(patch)
    return true
  }
  const state = store.getState()

  const seededProject = projectID(directory, g.projects)
  if (seededProject) commit({ project: seededProject })
  const paired = locationOf(directory).kind === "node"
  if (!paired && Object.keys(state.config ?? {}).length === 0 && Object.keys(g.config ?? {}).length > 0) {
    // A component's render can start this bootstrap, and listeners write to stores that other components read.
    if (commit({ config: g.config })) queueMicrotask(() => {
      if (!input.isStale?.()) emitSyncConfigChanged(directory, g.config)
    })
  }
  commit({ status: "partial" })
  if (input.isStale?.()) return "stale"

  const critical = Promise.allSettled([
    sessions.then(async (listed) => {
      if (listed !== "complete") return
      await read(async () => {
        let childCoverage = true
        const session_status = await readDirectoryStatusSnapshot(store, async () => {
          const gap = streamGapRevision()
          const statuses = await opencodeClient.getActiveSessionStatuses(directory)
          if (statuses === null) throw new Error("session.active failed")
          if (input.isStale?.()) throw new Error("Directory initialization superseded")
          const baselineRevision = store.getState().sessionRevision ?? 0
          const windowChildren = await readDirectoryWindowChildren(directory, Object.keys(statuses))
          if (input.isStale?.()) throw new Error("Directory initialization superseded")
          if (gap !== streamGapRevision()) throw new Error("Session stream changed during status read (503)")
          if (windowChildren === null) {
            childCoverage = false
            return store.getState().session_status
          }
          const children = [...windowChildren, ...detachedChildren(directory, Object.keys(statuses))]
          if (children.length > 0) {
            const current = store.getState()
            const sessions = new Map(current.session.map((session) => [session.id, session]))
            let merged = false
            for (const child of children) {
              const listed = sessions.get(child.id)
              if (listed && (hasKnownCost(listed) || !hasKnownCost(child))) continue
              if ((current.sessionDeletedRevision?.[child.id] ?? 0) > baselineRevision) continue
              sessions.set(child.id, child)
              merged = true
            }
            if (merged) {
              const session = [...sessions.values()].sort((a, b) => cmp(a.id, b.id))
              commit({ session, limit: Math.max(session.length, current.limit) })
            }
          }
          return selectHeldSessionStatuses(statuses, store.getState().session)
        })
        if (childCoverage) commit({ session_status, sessionStatusReady: true })
      }, "active-session")
    }),
    read(async () => {
      const reviveListedForms = watchListedForms(directory)
      let listed: FormRequest[] = []
      const form = await readDirectoryFormSnapshot(store, async () => [
        ...(listed = await opencodeClient.listPendingForms({ directories: [directory] })),
        ...heldDetachedRequests(directory, store.getState().form),
      ])
      if (!commit({ form })) return
      noteQuestionFormSnapshot(directory, Object.values(form).flat())
      reviveListedForms(listed)
    }),
    read(async () => {
      const permission = await readDirectoryPermissionSnapshot(store, async () => [
        ...await opencodeClient.listPendingPermissions({ directories: [directory] }),
        ...heldDetachedRequests(directory, store.getState().permission),
      ])
      commit({ permission })
    }),
    read(() => opencodeClient.getConfig(directory).then((config) => {
      if (commit({ config })) emitSyncConfigChanged(directory, config)
    }, (error: unknown) => {
      if (!paired || !isOpencodeNotFound(error)) throw error
    })),
    read(() =>
      opencodeClient.getLocation(directory).then((location) => {
        commit({
          project: location.project.id,
          path: { directory: directoryKeyOn(locationOf(directory), location.directory), worktree: directoryKeyOn(locationOf(directory), location.project.directory), home: g.path.home },
        })
      }),
    ),
  ])
  const enrichment = Promise.allSettled([
    read(() => opencodeClient.getVcs(directory).then((vcs) => commit({ vcs }))),
    read(() => refreshBackgroundShells(directory, (target) => opencodeClient.listRunningShells(target))),
  ])
  const [results, enrichmentResults] = await Promise.all([critical, enrichment])
  if (input.isStale?.()) return "stale"
  const enrichmentErrors = enrichmentResults.filter((result): result is PromiseRejectedResult => result.status === "rejected")
  if (enrichmentErrors.length) console.warn(`[bootstrap] optional enrichment failed for ${directory}`, enrichmentErrors[0].reason)
  const errors = results.filter((result): result is PromiseRejectedResult => result.status === "rejected")
  if (errors.length) {
    console.error(`[bootstrap] environment initialization failed for ${directory}`, errors[0].reason)
    return "failed"
  }
  commit({ status: "complete", requestCoverage: new Set(store.getState().session.filter((session) => !detachedChildDirectory(session.id, directory)).map((session) => session.id)) })
  return "complete"
}
