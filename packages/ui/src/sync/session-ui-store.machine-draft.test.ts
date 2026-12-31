import { afterEach, describe, expect, test } from "bun:test"
import { createProjectIdFromPath } from "@/lib/projectId"
import { applyNodeMarks, parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage"
import { isDirectoryOffline } from "@/lib/locations/liveness"
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore"
import { useSessionUIStore } from "./session-ui-store"

const machineDirectory = "/nodes/f0f00f5875a1/home/exedev/mh-proj"
const initialProjects = useProjectsStore.getState()
const initialDisplay = useSessionDisplayStore.getState()

afterEach(() => {
  getDeferredSafeStorage().removeItem("oc.chatInput.lastDraftTarget")
  useSessionUIStore.getState().closeNewSessionDraft()
  useProjectsStore.setState(initialProjects, true)
  useSessionDisplayStore.setState(initialDisplay, true)
  useDirectoryStore.setState({ currentDirectory: "", isHomeReady: true })
  useEnterprisePolicyStore.getState().resetForRuntime()
  applyNodeMarks([])
})

describe("a new session draft on a machine project", () => {
  test("keeps the machine project the sidebar named, not this computer's project", () => {
    useProjectsStore.setState({ projects: [{ id: "hub-app", path: "/Users/me/app", addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "hub-app" })
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: createProjectIdFromPath(machineDirectory), directoryOverride: machineDirectory })
    expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
      target: "project",
      selectedProjectId: createProjectIdFromPath(machineDirectory),
      directoryOverride: machineDirectory,
    })
  })

  test("New session from a machine project's session names that project, with or without its folder given, or this computer's copy of it", () => {
    useProjectsStore.setState({ projects: [{ id: "hub-app", path: "/Users/me/app", addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "hub-app" })
    const project = { directory: machineDirectory, path: "/home/exedev/mh-proj", worktrees: [`${machineDirectory}-fix`] }
    applyNodeMarks(parseNodeMarks([{ id: "f0f00f5875a1", state: "complete", reach: "online", projects: [project] }]))
    const draftOf = (directoryOverride?: string) => {
      useSessionUIStore.getState().openNewSessionDraft(directoryOverride ? { directoryOverride } : undefined)
      const { target, selectedProjectId, directoryOverride: directory } = useSessionUIStore.getState().newSessionDraft
      return { target, selectedProjectId, directory }
    }
    const inProject = (directory: string) => ({ target: "project", selectedProjectId: createProjectIdFromPath(machineDirectory), directory })

    expect(draftOf(machineDirectory)).toEqual(inProject(machineDirectory))
    expect(draftOf(`${machineDirectory}-fix`)).toEqual(inProject(`${machineDirectory}-fix`))
    useDirectoryStore.setState({ currentDirectory: machineDirectory })
    expect(draftOf()).toEqual(inProject(machineDirectory))

    applyNodeMarks(parseNodeMarks([{ id: "f0f00f5875a1", state: "complete", reach: "online", projects: [{ ...project, hubProjectDirectory: "/Users/me/app" }] }]))
    useProjectsStore.setState((state) => ({ projects: [...state.projects, { id: "hub-other", path: "/Users/me/other", addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "hub-other" }))
    expect(draftOf(machineDirectory).selectedProjectId).toBe("hub-app")
  })

  test("the draft a server switch opens, before the folder is known, stays on the project of the last draft", () => {
    useProjectsStore.setState({ projects: [{ id: "hub-app", path: "/Users/me/app", addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "hub-app" })
    applyNodeMarks(parseNodeMarks([{ id: "f0f00f5875a1", state: "complete", reach: "online", projects: [{ directory: machineDirectory, path: "/home/exedev/mh-proj" }] }]))
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: machineDirectory })
    useSessionUIStore.getState().closeNewSessionDraft()
    useDirectoryStore.setState({ currentDirectory: "/", isHomeReady: false })

    useSessionUIStore.getState().openNewSessionDraft({ automatic: true })
    expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
      target: "project",
      selectedProjectId: createProjectIdFromPath(machineDirectory),
      directoryOverride: machineDirectory,
    })
  })

  test("an id that is not that folder's machine project is not taken on trust", () => {
    useProjectsStore.setState({ projects: [{ id: "hub-app", path: "/Users/me/app", addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "hub-app" })
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "made-up", directoryOverride: machineDirectory })
    expect(useSessionUIStore.getState().newSessionDraft.selectedProjectId).toBeNull()
  })
})

describe("the project header's new session on a shared project", () => {
  const hubApp = { id: "hub-app", path: "/Users/me/app", addedAt: 1, lastOpenedAt: 1 }
  const hubOther = { id: "hub-other", path: "/Users/me/other", addedAt: 1, lastOpenedAt: 1 }

  const shareHubApp = () => {
    useProjectsStore.setState({ projects: [hubApp, hubOther], activeProjectId: "hub-app" })
    applyNodeMarks(parseNodeMarks([{
      id: "f0f00f5875a1",
      state: "complete",
      reach: "online",
      projects: [{ directory: machineDirectory, path: "/home/exedev/mh-proj", hubProjectDirectory: "/Users/me/app", worktrees: [`${machineDirectory}-fix`] }],
    }]))
  }

  // The machine group's "+" is how the last-used machine gets recorded.
  const useMachineLast = () => {
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: machineDirectory })
    useSessionUIStore.getState().closeNewSessionDraft()
    useDirectoryStore.setState({ currentDirectory: "/Users/me/app", isHomeReady: true })
  }

  test("opens on the machine the project was last used on", () => {
    shareHubApp()
    useMachineLast()

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
      target: "project",
      selectedProjectId: "hub-app",
      directoryOverride: machineDirectory,
    })
    expect(JSON.parse(getDeferredSafeStorage().getItem("oc.chatInput.lastDraftTarget") ?? "null")).toMatchObject({
      projectId: "hub-app",
      directory: machineDirectory,
    })
  })

  test("a plain project draft still opens at the local root", () => {
    shareHubApp()
    useMachineLast()

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app" })

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe("/Users/me/app")
  })

  test("falls back to the local root when the last draft was another project", () => {
    shareHubApp()
    useMachineLast()

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-other", directoryOverride: "/Users/me/other", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
      selectedProjectId: "hub-other",
      directoryOverride: "/Users/me/other",
    })
  })

  test("falls back to the local root when that machine checkout is gone", () => {
    shareHubApp()
    useMachineLast()
    applyNodeMarks([])

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe("/Users/me/app")
  })

  test("a local worktree as the last draft does not move the header's draft off the root", () => {
    shareHubApp()
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app-fix" })
    useSessionUIStore.getState().closeNewSessionDraft()

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe("/Users/me/app")
  })

  test("separate by machine keeps this computer's header on this computer", () => {
    shareHubApp()
    useMachineLast()
    useSessionDisplayStore.setState({ splitByComputer: true, projectDisplayMode: "all", sidebarGrouping: "project" })

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe("/Users/me/app")
  })

  test("a machine worktree as the last draft opens at the checkout root", () => {
    shareHubApp()
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: `${machineDirectory}-fix` })
    useSessionUIStore.getState().closeNewSessionDraft()
    useDirectoryStore.setState({ currentDirectory: "/Users/me/app", isHomeReady: true })

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(machineDirectory)
  })

  test("falls back to the local root when that machine is known unreachable", () => {
    shareHubApp()
    useMachineLast()
    applyNodeMarks(parseNodeMarks([{
      id: "f0f00f5875a1",
      state: "complete",
      reach: "unreachable",
      projects: [{ directory: machineDirectory, path: "/home/exedev/mh-proj", hubProjectDirectory: "/Users/me/app" }],
    }]))
    expect(isDirectoryOffline(machineDirectory)).toBe(true)

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", preferLastUsedMachine: true })

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe("/Users/me/app")
  })

  const clickHeader = (project = hubApp) => {
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: project.path, preferLastUsedMachine: true })
    return useSessionUIStore.getState().newSessionDraft.directoryOverride
  }

  const rememberedDirectory = () => JSON.parse(getDeferredSafeStorage().getItem("oc.chatInput.lastDraftTarget") ?? "null")?.directory

  test("a click before the machines report keeps the machine for the next click", () => {
    shareHubApp()
    useMachineLast()
    useNodesStore.getState().resetForRuntimeSwitch()

    expect(clickHeader()).toBe("/Users/me/app")
    expect(rememberedDirectory()).toBe(machineDirectory)

    shareHubApp()
    expect(clickHeader()).toBe(machineDirectory)
  })

  test("a machine whose project list is still unread keeps its place too", () => {
    shareHubApp()
    useMachineLast()
    useNodesStore.getState().resetForRuntimeSwitch()
    applyNodeMarks(parseNodeMarks([{ id: "f0f00f5875a1", state: "unknown", reach: "checking", projectsKnown: false }]))

    expect(clickHeader()).toBe("/Users/me/app")
    expect(rememberedDirectory()).toBe(machineDirectory)

    shareHubApp()
    expect(clickHeader()).toBe(machineDirectory)
  })

  test("a checkout whose repository could not be read keeps its place too", () => {
    shareHubApp()
    useMachineLast()
    const project = { directory: machineDirectory, path: "/home/exedev/mh-proj" }
    for (const unread of [
      { projects: [{ ...project, identityUnread: true }] },
      { projects: [project], hubProjectsUnread: ["/Users/me/app"] },
    ]) {
      useNodesStore.getState().resetForRuntimeSwitch()
      applyNodeMarks(parseNodeMarks([{ id: "f0f00f5875a1", state: "complete", reach: "online", ...unread }]))
      expect(clickHeader()).toBe("/Users/me/app")
      expect(rememberedDirectory()).toBe(machineDirectory)
    }
  })

  test("another project's click before the machines report is remembered", () => {
    shareHubApp()
    useMachineLast()
    useNodesStore.getState().resetForRuntimeSwitch()

    expect(clickHeader(hubOther)).toBe("/Users/me/other")
    expect(rememberedDirectory()).toBe("/Users/me/other")
  })

  test("a checkout the machine no longer lists is forgotten", () => {
    shareHubApp()
    useMachineLast()
    applyNodeMarks(parseNodeMarks([{ id: "f0f00f5875a1", state: "complete", reach: "online", projects: [] }]))

    expect(clickHeader()).toBe("/Users/me/app")
    expect(rememberedDirectory()).toBe("/Users/me/app")
  })

  test("a hidden machine is not the target even with its checkout listed", () => {
    shareHubApp()
    useMachineLast()
    useSessionDisplayStore.setState({ showOtherMachines: false })

    expect(clickHeader()).toBe("/Users/me/app")
  })

  test("a machine the policy turned off is not the target", () => {
    shareHubApp()
    useMachineLast()
    useEnterprisePolicyStore.setState({ status: "known", remoteMachines: false })

    expect(clickHeader()).toBe("/Users/me/app")
  })

  describe("with a session of the project open", () => {
    const otherMachineDirectory = "/nodes/a1b2c3d4e5f6/srv/mh-proj"
    const shareOnTwoMachines = (otherReach = "online") => applyNodeMarks(parseNodeMarks([
      { id: "f0f00f5875a1", state: "complete", reach: "online", projects: [{ directory: machineDirectory, path: "/home/exedev/mh-proj", hubProjectDirectory: "/Users/me/app" }] },
      { id: "a1b2c3d4e5f6", state: "complete", reach: otherReach, projects: [{ directory: otherMachineDirectory, path: "/srv/mh-proj", hubProjectDirectory: "/Users/me/app" }] },
    ]))
    const openSession = (directory: string) => {
      useSessionUIStore.getState().setCurrentSession("ses_open", directory, { confirmedDirectory: true })
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(directory)
    }

    afterEach(() => useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null }))

    for (const lead of [undefined, true]) {
      const click = () => {
        useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "hub-app", directoryOverride: "/Users/me/app", lead, preferLastUsedMachine: true })
        const { directoryOverride, lead: opened } = useSessionUIStore.getState().newSessionDraft
        expect(opened).toBe(lead)
        return directoryOverride
      }
      const name = lead ? "New lead" : "+"

      test(`${name} follows that session's machine over the last draft's`, () => {
        shareHubApp()
        shareOnTwoMachines()
        useMachineLast()
        openSession(otherMachineDirectory)

        expect(click()).toBe(otherMachineDirectory)
        expect(rememberedDirectory()).toBe(otherMachineDirectory)
      })

      test(`${name} stays here when that session is on this computer`, () => {
        shareHubApp()
        useMachineLast()
        openSession("/Users/me/app")

        expect(click()).toBe("/Users/me/app")
      })
    }

    test("an unreachable machine of that session is not the target", () => {
      shareHubApp()
      shareOnTwoMachines("unreachable")
      useMachineLast()
      openSession(otherMachineDirectory)

      expect(clickHeader()).toBe("/Users/me/app")
    })

    test("a session of another project leaves the last draft in charge", () => {
      shareHubApp()
      useMachineLast()
      openSession("/Users/me/other")

      expect(clickHeader()).toBe(machineDirectory)
    })
  })
})
