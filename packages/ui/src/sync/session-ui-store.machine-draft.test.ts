import { afterEach, describe, expect, test } from "bun:test"
import { createProjectIdFromPath } from "@/lib/projectId"
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store"
import { useDirectoryStore } from "@/stores/useDirectoryStore"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { useSessionUIStore } from "./session-ui-store"

const machineDirectory = "/nodes/f0f00f5875a1/home/exedev/mh-proj"
const initialProjects = useProjectsStore.getState()

afterEach(() => {
  useSessionUIStore.getState().closeNewSessionDraft()
  useProjectsStore.setState(initialProjects, true)
  useDirectoryStore.setState({ currentDirectory: "", isHomeReady: true })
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
