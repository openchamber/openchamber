import { afterEach, beforeEach, expect, spyOn, test } from "bun:test"
import * as gitHttp from "@/lib/gitApiHttp"
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectories"
import { opencodeClient } from "@/lib/opencode/client"
import { createProjectIdFromPath } from "@/lib/projectId"
import type { Model } from "@/lib/opencode/model"
import { useConfigStore } from "@/stores/useConfigStore"
import { createEmptyDirectoryScopedConfig } from "@/stores/config/directorySnapshots"
import type { ProviderWithModelList } from "@/stores/config/types"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { leaveDraftSelection } from "./draft-selection"
import { useSelectionStore } from "./selection-store"
import { useSessionUIStore } from "./session-ui-store"

const DIRECTORY = "/repo"
const initialConfig = useConfigStore.getState()
const initialProjects = useProjectsStore.getState()

const model = (id: string): Model => ({
  id, modelID: id, providerID: "local", name: id,
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  variants: [{ id: "high" }], time: { released: 0 }, cost: [],
  status: "active", enabled: true, limit: { context: 1, output: 1 },
})
const providers: ProviderWithModelList[] = [{
  id: "local", name: "Local", activation: "enabled", package: "local",
  models: ["default", "qwen", "claude"].map(model),
}]

const openDraft = (workDraftId: string) => useSessionUIStore.getState().openNewSessionDraft({
  selectedProjectId: "repo", directoryOverride: DIRECTORY, workDraftId,
})
const shown = () => {
  const { currentModelId, currentVariant, currentAgentName } = useConfigStore.getState()
  return { model: currentModelId, variant: currentVariant, agent: currentAgentName }
}
const pick = (model: string) => {
  useConfigStore.getState().setProvider("local")
  useConfigStore.getState().setModel(model)
}
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await null
}
const waitForStartFolder = async () => {
  await new Promise<void>((resolve) => {
    const unsubscribe = useSessionUIStore.subscribe((state) => {
      if (!state.newSessionDraft.worktreeStartDirectory?.directory) return
      unsubscribe()
      resolve()
    })
  })
  await settle()
}

beforeEach(() => {
  const catalog = { ...createEmptyDirectoryScopedConfig(providers, []), providersLoaded: true, agentsLoaded: true }
  useProjectsStore.setState({ projects: [{ id: "repo", path: DIRECTORY, addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "repo" })
  useConfigStore.setState({
    ...catalog, isConnected: false, activeDirectoryKey: DIRECTORY, directoryScoped: { [DIRECTORY]: catalog },
    settingsDefaultsLoaded: true, settingsDefaultModel: "local/default",
  })
})

afterEach(() => {
  useSessionUIStore.getState().closeNewSessionDraft()
  useSelectionStore.setState({ draftSelections: new Map() })
  useSessionUIStore.setState({ availableWorktreesByProject: new Map() })
  useConfigStore.setState(initialConfig, true)
  useProjectsStore.setState(initialProjects, true)
  useDirectoryStore.setState({ currentDirectory: "" })
})

test("a draft returns to the model and effort picked in it after another chat used other ones", async () => {
  openDraft("draft-a")
  await settle()
  pick("qwen")
  useConfigStore.getState().setCurrentVariantOverride("high", undefined)

  useSessionUIStore.getState().closeNewSessionDraft()
  pick("claude")
  openDraft("draft-a")
  expect(shown()).toMatchObject({ model: "qwen", variant: "high" })
  await settle()
  expect(shown()).toMatchObject({ model: "qwen", variant: "high" })

  openDraft("draft-b")
  await settle()
  expect(shown().model).toBe("default")
  openDraft("draft-a")
  await settle()
  expect(shown().model).toBe("qwen")
})

test("a draft nobody picked a model in keeps following the default", async () => {
  openDraft("draft-a")
  await settle()
  useSessionUIStore.getState().closeNewSessionDraft()
  pick("claude")
  useConfigStore.setState({ settingsDefaultModel: "local/qwen" })
  openDraft("draft-a")
  await settle()
  expect(shown().model).toBe("qwen")
})

test("a folder already switched away from the draft does not overwrite its pick", async () => {
  openDraft("draft-a")
  await settle()
  pick("qwen")
  useSessionUIStore.getState().closeNewSessionDraft()
  openDraft("draft-a")
  await settle()
  void useConfigStore.getState().activateDirectory("/other")
  useConfigStore.setState({ currentProviderId: "local", currentModelId: "claude", selectionSource: "manual" })
  useSessionUIStore.getState().closeNewSessionDraft()
  openDraft("draft-a")
  await settle()
  expect(shown().model).toBe("qwen")
})

const WORKTREE = "/repo-worktrees/feature"
const openWorktreeDraft = (workDraftId: string) => {
  useSessionUIStore.setState({
    availableWorktreesByProject: new Map([[DIRECTORY, [{ path: WORKTREE, projectDirectory: DIRECTORY, branch: "feature", label: "feature" }]]]),
  })
  useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "repo", directoryOverride: WORKTREE, workDraftId })
}

test("a model picked while a worktree draft resolves its folder stays", async () => {
  const catalog = useConfigStore.getState().directoryScoped[DIRECTORY]
  useConfigStore.setState({ directoryScoped: { [DIRECTORY]: catalog, [WORKTREE]: catalog } })
  openWorktreeDraft("draft-w")
  pick("qwen")
  expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory?.directory).toBeNull()
  await waitForStartFolder()
  expect(shown().model).toBe("qwen")
})

test("another chat's pick in the worktree does not become a new draft's pick", async () => {
  const catalog = useConfigStore.getState().directoryScoped[DIRECTORY]
  useConfigStore.setState({ directoryScoped: {
    [DIRECTORY]: catalog,
    [WORKTREE]: { ...catalog, currentProviderId: "local", currentModelId: "claude", selectionSource: "manual" },
  } })
  openWorktreeDraft("draft-w")
  await waitForStartFolder()
  expect(shown().model).toBe("default")
})

test("a draft moved from a worktree to its project keeps the model picked there", async () => {
  const catalog = useConfigStore.getState().directoryScoped[DIRECTORY]
  useConfigStore.setState({ directoryScoped: { [DIRECTORY]: catalog, [WORKTREE]: catalog } })
  openWorktreeDraft("draft-w")
  await waitForStartFolder()
  useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: "repo", directoryOverride: DIRECTORY })
  await settle()
  expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory ?? null).toBeNull()
  pick("qwen")
  useSessionUIStore.getState().closeNewSessionDraft()
  pick("claude")
  openDraft("draft-w")
  await settle()
  expect(shown().model).toBe("qwen")
})

for (const prefix of ["", "app"]) test(`selecting the same worktree keeps its resolved ${prefix || 'root'} folder`, async () => {
  const read = spyOn(gitHttp, "resolveGitRepositoryPrefix").mockResolvedValue(prefix)
  const validate = spyOn(gitHttp, "validateWorktreeDirectory").mockImplementation(async (resolvedCwd, resolvedWorktreeRoot) =>
    ({ valid: true, insideWorktreeRoot: true, resolvedCwd, resolvedWorktreeRoot }))
  try {
    openWorktreeDraft("work")
    await waitForStartFolder()
    const ui = useSessionUIStore.getState()
    const start = ui.newSessionDraft.worktreeStartDirectory
    expect(start?.directory).toBe(prefix ? `${WORKTREE}/${prefix}` : WORKTREE)
    ui.setNewSessionDraftTarget({ projectId: "repo", directoryOverride: WORKTREE })
    ui.overrideNewSessionDraftTarget({ directoryOverride: WORKTREE, preserveDirectoryOverride: true })
    expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory).toEqual(start)
    expect(read).toHaveBeenCalledTimes(1)
  } finally { read.mockRestore(); validate.mockRestore() }
})

test("identifying the existing project keeps its start folder during discovery", () => {
  const ui = useSessionUIStore.getState()
  ui.openNewSessionDraft({ target: "project", directoryOverride: DIRECTORY })
  const draft = useSessionUIStore.getState().newSessionDraft
  useSessionUIStore.setState({ newSessionDraft: { ...draft, selectedProjectId: null } })
  ui.setDraftWorktreeStartDirectory(draft.draftId, DIRECTORY, null)
  ui.setNewSessionDraftTarget({ projectId: "repo", directoryOverride: DIRECTORY })
  expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory).toEqual({ worktreeRoot: DIRECTORY, directory: null })
  const id = createProjectIdFromPath(DIRECTORY)
  useProjectsStore.setState({ projects: [{ ...useProjectsStore.getState().projects[0], id }], activeProjectId: id })
  ui.setNewSessionDraftTarget({ projectId: id, directoryOverride: DIRECTORY })
  expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory).toEqual({ worktreeRoot: DIRECTORY, directory: null })
})

test("changing project within the same checkout resolves the new project's own folder", async () => {
  const read = spyOn(gitHttp, "resolveGitRepositoryPrefix").mockImplementation(async path => path === DIRECTORY ? "" : "app")
  const validate = spyOn(gitHttp, "validateWorktreeDirectory").mockImplementation(async (resolvedCwd, resolvedWorktreeRoot) =>
    ({ valid: true, insideWorktreeRoot: true, resolvedCwd, resolvedWorktreeRoot }))
  try {
    const projects = useProjectsStore.getState().projects
    useProjectsStore.setState({ projects: [...projects, { ...projects[0], id: 'app', path: `${DIRECTORY}/app` }] })
    openWorktreeDraft('work')
    await waitForStartFolder()
    const ui = useSessionUIStore.getState()
    expect(ui.newSessionDraft.worktreeStartDirectory?.directory).toBe(WORKTREE)
    ui.setNewSessionDraftTarget({ projectId: 'app', directoryOverride: WORKTREE })
    expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory?.directory).toBeNull()
    await waitForStartFolder()
    expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory?.directory).toBe(`${WORKTREE}/app`)
  } finally { read.mockRestore(); validate.mockRestore() }
})

for (const target of ["primary", "chat", "override", "request", "other worktree", "recovery"]) {
  test(`a late start folder cannot follow a draft to ${target}`, async () => {
    const other = "/repo-worktrees/second"
    let finish!: (prefix: string) => void
    const first = new Promise<string>(resolve => { finish = resolve })
    const read = spyOn(gitHttp, "resolveGitRepositoryPrefix").mockImplementationOnce(() => first).mockResolvedValue("")
    const availability = spyOn(opencodeClient, "getDirectoryAvailability").mockResolvedValue(target === "recovery" ? "missing" : "available")
    const active: Array<string | null | undefined> = []
    useConfigStore.setState({ activateDirectory: async directory => { active.push(directory) } })
    const seen: string[] = []
    const stop = useSessionUIStore.subscribe(({ newSessionDraft: draft }) => {
      if (draft.worktreeStartDirectory && draft.worktreeStartDirectory.worktreeRoot !== draft.directoryOverride) seen.push(draft.worktreeStartDirectory.worktreeRoot)
    })
    try {
      useSessionUIStore.setState({ availableWorktreesByProject: new Map([[DIRECTORY,
        [WORKTREE, other].map(path => ({ path, projectDirectory: DIRECTORY, branch: 'topic', label: 'topic' }))]]) })
      const ui = useSessionUIStore.getState()
      ui.openNewSessionDraft({ selectedProjectId: 'repo', directoryOverride: WORKTREE, workDraftId: 'work' })
      const pending = useSessionUIStore.getState().newSessionDraft
      expect(pending.worktreeStartDirectory).toEqual({ worktreeRoot: WORKTREE, directory: null })
      if (target === 'chat') ui.setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null })
      if (target === 'primary') ui.setNewSessionDraftTarget({ projectId: 'repo', directoryOverride: DIRECTORY })
      if (target === 'other worktree') ui.setNewSessionDraftTarget({ projectId: 'repo', directoryOverride: other })
      if (target === 'override') ui.overrideNewSessionDraftTarget({ directoryOverride: DIRECTORY })
      if (target === 'request') {
        ui.setPendingDraftWorktreeRequest('creating')
        ui.resolvePendingDraftWorktreeTarget('creating', DIRECTORY)
      }
      await settle()
      const next = useSessionUIStore.getState().newSessionDraft
      expect(next.draftId).toBe(pending.draftId)
      expect(next.directoryOverride).toBe(target === 'chat' ? null : target === 'other worktree' ? other : DIRECTORY)
      active.length = 0
      finish("")
      await settle()
      expect(active).not.toContain(WORKTREE)
      expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory ?? null).toEqual(
        target === 'other worktree' ? { worktreeRoot: other, directory: other } : null)
      const selected = useSessionUIStore.getState().newSessionDraft
      ui.setDraftWorktreeStartDirectory(pending.draftId, WORKTREE, `${WORKTREE}/late`)
      expect(useSessionUIStore.getState().newSessionDraft).toBe(selected)
      expect(seen).toEqual([])
    } finally {
      finish("")
      await settle()
      stop()
      read.mockRestore()
      availability.mockRestore()
    }
  })
}

test("a draft open across a server switch returns with its model", async () => {
  openDraft("draft-a")
  await settle()
  pick("qwen")
  const ui = useSessionUIStore.getState()
  leaveDraftSelection(ui.newSessionDraft)
  ui.prepareForRuntimeSwitch("http://first.test")
  useConfigStore.setState({ currentProviderId: "", currentModelId: "", selectionSource: "auto", directoryScoped: {} })
  ui.restoreForRuntimeSwitch("http://first.test", "http://second.test")
  expect(shown().model).toBe("qwen")
})

test("after a server switch, a worktree draft keeps saving picks for its start folder", async () => {
  const startFolder = `${WORKTREE}/ai`
  const catalog = useConfigStore.getState().directoryScoped[DIRECTORY]
  useConfigStore.setState({ directoryScoped: { [DIRECTORY]: catalog, [WORKTREE]: catalog, [startFolder]: catalog } })
  openWorktreeDraft("draft-w")
  await waitForStartFolder()
  const ui = useSessionUIStore.getState()
  ui.setDraftWorktreeStartDirectory(ui.newSessionDraft.draftId, WORKTREE, startFolder)
  ui.prepareForRuntimeSwitch("http://first.test")
  ui.restoreForRuntimeSwitch("http://first.test", "http://second.test")
  expect(useConfigStore.getState().activeDirectoryKey).toBe(startFolder)
  pick("qwen")
  useSessionUIStore.getState().closeNewSessionDraft()
  expect(useSelectionStore.getState().getDraftSelection("draft-w")?.modelId).toBe("qwen")
})

test("moving a chat draft into a worktree does not take the model of a chat there", async () => {
  const catalog = useConfigStore.getState().directoryScoped[DIRECTORY]
  useConfigStore.setState({ directoryScoped: {
    [DIRECTORY]: catalog,
    [WORKTREE]: { ...catalog, currentProviderId: "local", currentModelId: "claude", selectionSource: "manual" },
  } })
  openWorktreeDraft("draft-other")
  await waitForStartFolder()
  useSessionUIStore.getState().openNewSessionDraft({ target: "chat", workDraftId: "draft-c" })
  useDirectoryStore.getState().setDirectory(DIRECTORY)
  useConfigStore.setState((state) => ({ directoryScoped: {
    ...state.directoryScoped,
    [WORKTREE]: { ...catalog, currentProviderId: "local", currentModelId: "claude", selectionSource: "manual" },
  } }))
  useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: "repo", directoryOverride: WORKTREE })
  await waitForStartFolder()
  expect(shown().model).toBe("default")
})
