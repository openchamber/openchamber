import type { SpaceEntry } from "@/lib/spaces/spaces-api";

export const spacesProject = { id: "project-fixture", path: "/work/fixture-project" };
export const staleReadFailure = "The list could not be refreshed.";
const space = (id: string, name: string, projectDirectory: string | null, state: SpaceEntry["state"]): SpaceEntry => ({
  id, name, placeId: "local", machine: null, projectDirectory, directory: `/spaces/${id}`, projectFolder: { path: null, found: null }, state,
  stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
});
export const currentSpaces = [
  space("a00000000001", "Review release — Перевірка перед публікацією", spacesProject.path, "running"),
  space("a00000000002", "Release candidate", `${spacesProject.path}/`, "exited"),
  space("a00000000003", "Other project's space", "/work/other", "running"),
  space("a00000000004", "Unassigned space", null, "running"),
];

type State = { id: string; width: number; rtl: boolean; hasProject: boolean; mode: "loading" | "empty" | "list" | "failed" | "stale" | "known-error" };
const state = (id: string, options: Partial<State> = {}): State => ({ id: `spaces-view-${id}`, width: 680, rtl: false, mode: "empty", hasProject: true, ...options });
export const spacesViewStates = [
  state("base"), state("missing-project", { hasProject: false }), state("loading", { mode: "loading" }), state("list", { mode: "list" }),
  state("failed", { mode: "failed" }), state("stale", { mode: "stale" }), state("known-error", { mode: "known-error" }),
  state("narrow", { mode: "list", width: 340 }), state("rtl", { mode: "list", rtl: true }),
];
export const spacesViewState = (name: string) => spacesViewStates.find(({ id }) => id === name) ?? spacesViewStates[0];
