import type { OpenCodeClient } from "@opencode/client"
import { normalizePath } from "@/lib/pathNormalization"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { shellCancellationNote, type RunningShell, type ShellToStop } from "./background-shell"

export type ShellStopParams = {
  sessionID: string
  sessionDirectory?: string | null
  shells: readonly [ShellToStop, ...ShellToStop[]]
}

export type ShellList = { directory: string; shells: RunningShell[] }
export type ShellListRequest = { promise: Promise<ShellList>; ownsRuntime: () => boolean }

type ShellStopDependencies = {
  clientFor: (directory?: string | null) => OpenCodeClient
  list: (directory: string) => Promise<ShellList>
  call: <T>(operation: string, run: () => Promise<T>) => Promise<T>
  isNotFound: (error: Error) => boolean
  isListUnavailable: (error: Error) => boolean
}

export async function stopShells(params: ShellStopParams, deps: ShellStopDependencies): Promise<readonly string[]> {
  const ownsRuntime = captureRuntimeInstance()
  const ensureRuntime = () => { if (!ownsRuntime()) throw new Error("Commands were not stopped because the runtime changed.") }
  const directoryKey = (directory: string) => normalizePath(directory) ?? directory
  const directories = new Map<string, string>()
  for (const shell of params.shells) {
    const key = directoryKey(shell.shellDirectory)
    if (!directories.has(key)) directories.set(key, shell.shellDirectory)
  }
  const runningByDirectory = new Map<string, Set<string> | null>()
  const failedDirectories = new Map<string, unknown>()
  await Promise.all([...directories].map(async ([key, directory]) => {
    try {
      const listed = await deps.list(directory)
      runningByDirectory.set(key, new Set(listed.shells.map((shell) => shell.id)))
    } catch (error) {
      if (error instanceof Error && (deps.isNotFound(error) || deps.isListUnavailable(error))) runningByDirectory.set(key, null)
      else failedDirectories.set(key, error)
    }
  }))
  ensureRuntime()
  const missing = new Set<string>()
  const live = params.shells.filter((shell) => {
    const key = directoryKey(shell.shellDirectory)
    if (failedDirectories.has(key)) return false
    const running = runningByDirectory.get(key)
    if (running === null || running?.has(shell.shellID)) return true
    missing.add(shell.shellID)
    return false
  })
  const [first, ...rest] = live
  const failures = [...failedDirectories.values()]
  const throwFailures = () => {
    if (failures.length === 1) throw failures[0]
    if (failures.length > 1) throw new AggregateError(failures, "Some background commands could not be stopped.")
  }
  if (!first) {
    throwFailures()
    return [...missing]
  }

  const note = shellCancellationNote([first, ...rest])
  // external: https://github.com/anomalyco/opencode/blob/v2.4.1/packages/protocol/src/groups/job.ts job.cancel (2.4.0) reports an agent's command as cancelled; a command the user ran is no job, and a server without job.list (before 2.3) or job.cancel (before 2.4) gets its shells removed.
  const jobs = await deps.clientFor(params.sessionDirectory).experimental.job.list({ status: "running" })
    .then((running) => new Set(running.map((job) => job.id)), () => new Set<string>())
  ensureRuntime()
  await deps.call("session.synthetic", () =>
    deps.clientFor(params.sessionDirectory).session.synthetic({
      sessionID: params.sessionID,
      text: note.text,
      description: note.description,
      metadata: note.metadata,
      resume: false,
    }),
  )
  ensureRuntime()
  const remove = async (shell: ShellToStop): Promise<boolean> => {
    ensureRuntime()
    try {
      await deps.call("shell.remove", () => deps.clientFor(shell.shellDirectory).shell.remove({ id: shell.shellID }))
      return false
    } catch (error) {
      if (!(error instanceof Error)) throw error
      if (deps.isNotFound(error)) return true
      throw error
    }
  }
  const removals = await Promise.allSettled(live.map(async (shell) => {
    ensureRuntime()
    if (!jobs.has(shell.shellID)) return remove(shell)
    try {
      await deps.clientFor(shell.shellDirectory).experimental.job.cancel({ id: shell.shellID, quiet: true })
      return false
    } catch {
      return remove(shell)
    }
  }))
  ensureRuntime()
  for (const [index, result] of removals.entries()) {
    if (result.status === "fulfilled" && result.value) missing.add(live[index].shellID)
  }
  for (const result of removals) if (result.status === "rejected") failures.push(result.reason)
  throwFailures()
  return params.shells.filter((shell) => missing.has(shell.shellID)).map((shell) => shell.shellID)
}
