import type { ProjectEntry, TrackerContainer } from "@/lib/api/types";
import type { TrackerAccount } from "@/lib/trackers/types";

export const projects: readonly ProjectEntry[] = [
  { id: "shell", path: "/work/chamber", label: "Chamber" },
  { id: "api", path: "/work/team/api", label: "Team API" },
  { id: "intl", path: "/work/docs", label: "مشروع التوثيق الطويل جدًا لجميع أعضاء الفريق", icon: "code" },
];
export const repositories = ["/work/app", "/work/team/api"];
const project = { id: "p-1", key: "PROJ", name: "Project" };
const board = { id: "b-1", key: null, name: "Board" };
export const containers: readonly TrackerContainer[] = [
  project,
  { ...board, kind: "board", parent: project },
  { id: "s-1", key: null, name: "Sprint 1", kind: "sprint", parent: board },
];
export const accounts: readonly TrackerAccount[] = [
  { id: "a", name: "Primary", instance: "https://primary.example.test", current: true },
  { id: "b", name: "Secondary", instance: "https://secondary.example.test", current: false },
];

type Frame = { id: string; width: number; direction: "ltr" | "rtl" };
type ProjectCase = Frame & { kind: "project"; selected: number; sheet: boolean; size: "toolbar" | "inline" };
type RepositoryCase = Frame & { kind: "repository"; selected: string | null; allAvailable: boolean; sheet: boolean; empty?: boolean };
type ContainerCase = Frame & {
  kind: "container"; provider: string; selected: string | null; mapping: boolean;
  accountState: "unloaded" | "disconnected" | "connected" | "accounts";
  result?: "success" | "error" | "pending";
};
export type SourceBoardPickerState = ProjectCase | RepositoryCase | ContainerCase;

export const sourceBoardPickersStates: readonly SourceBoardPickerState[] = [
  { id: "board-project", kind: "project", width: 360, direction: "ltr", selected: 0, sheet: false, size: "toolbar" },
  { id: "board-project-sheet", kind: "project", width: 360, direction: "ltr", selected: 1, sheet: true, size: "toolbar" },
  { id: "board-project-inline-rtl", kind: "project", width: 150, direction: "rtl", selected: 2, sheet: false, size: "inline" },
  { id: "board-repo", kind: "repository", width: 360, direction: "ltr", selected: repositories[1], allAvailable: true, sheet: false },
  { id: "board-repo-all-selected", kind: "repository", width: 360, direction: "ltr", selected: null, allAvailable: true, sheet: false },
  { id: "board-repo-sheet", kind: "repository", width: 360, direction: "ltr", selected: repositories[1], allAvailable: true, sheet: true },
  { id: "board-repo-sheet-all-selected", kind: "repository", width: 360, direction: "ltr", selected: null, allAvailable: true, sheet: true },
  { id: "board-repo-sheet-empty", kind: "repository", width: 240, direction: "rtl", selected: null, allAvailable: false, sheet: true, empty: true },
  { id: "board-container-unloaded", kind: "container", provider: "linear", width: 360, direction: "ltr", selected: null, mapping: true, accountState: "unloaded" },
  { id: "board-container-disconnected", kind: "container", provider: "disconnected", width: 360, direction: "ltr", selected: null, mapping: true, accountState: "disconnected" },
  { id: "board-container-selected", kind: "container", provider: "nested", width: 360, direction: "ltr", selected: "s-1", mapping: true, accountState: "connected" },
  { id: "board-container-hidden", kind: "container", provider: "unsupported", width: 360, direction: "ltr", selected: null, mapping: false, accountState: "disconnected" },
  { id: "board-account-success", kind: "container", provider: "multi", width: 360, direction: "ltr", selected: null, mapping: true, accountState: "accounts", result: "success" },
  { id: "board-account-error", kind: "container", provider: "multi-error", width: 360, direction: "ltr", selected: null, mapping: false, accountState: "accounts", result: "error" },
  { id: "board-account-pending", kind: "container", provider: "multi-pending", width: 360, direction: "ltr", selected: null, mapping: true, accountState: "accounts", result: "pending" },
];
