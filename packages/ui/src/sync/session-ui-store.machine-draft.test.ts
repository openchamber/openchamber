import { afterEach, describe, expect, test } from "bun:test"
import { createProjectIdFromPath } from "@/lib/projectId"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { useSessionUIStore } from "./session-ui-store"

const machineDirectory = "/nodes/f0f00f5875a1/home/exedev/mh-proj"
const initialProjects = useProjectsStore.getState()

afterEach(() => {
  useSessionUIStore.getState().closeNewSessionDraft()
  useProjectsStore.setState(initialProjects, true)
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

  test("an id that is not that folder's machine project is not taken on trust", () => {
    useProjectsStore.setState({ projects: [{ id: "hub-app", path: "/Users/me/app", addedAt: 1, lastOpenedAt: 1 }], activeProjectId: "hub-app" })
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: "made-up", directoryOverride: machineDirectory })
    expect(useSessionUIStore.getState().newSessionDraft.selectedProjectId).toBeNull()
  })
})
