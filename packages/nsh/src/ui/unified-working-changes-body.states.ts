import type { GitStatus } from "@/lib/api/types";
import type { ProjectRepository } from "@/lib/projectRepositories";

export const workingRoot = "/working-review";
export const nestedRoot = `${workingRoot}/web`;
export const firstPath = "src/first.ts";
export const secondPath = "src/second.ts";
export const nestedPath = "src/index.ts";
export const focusOnNested = { path: "web/src/index.ts", staged: false, nonce: 1 };

export type WorkingBodyState = {
  id: string;
  listed?: boolean;
  wide?: boolean;
  empty?: boolean;
  staged?: boolean;
  reviewed?: "all" | "some";
  interactive?: "refresh" | "focus";
  pending?: boolean;
  reverting?: boolean;
  lineCountsPending?: boolean;
  opening?: boolean;
  width?: number;
  locale?: "ar";
};
const states: readonly WorkingBodyState[] = [
  { id: "base" },
  { id: "empty", empty: true },
  { id: "empty-repositories", empty: true, listed: true },
  { id: "nested", listed: true },
  { id: "staged", listed: true, staged: true },
  { id: "wide", listed: true, wide: true, staged: true, width: 860 },
  { id: "wide-opening", listed: true, wide: true, width: 860, opening: true },
  { id: "wide-loading-counts", wide: true, width: 860, lineCountsPending: true },
  { id: "all-reviewed", listed: true, reviewed: "all" },
  { id: "single-reviewed", reviewed: "all" },
  { id: "reviewed-count", listed: true, reviewed: "some" },
  { id: "focus", listed: true, interactive: "focus" },
  { id: "refresh", interactive: "refresh" },
  { id: "pending", pending: true },
  { id: "reverting", reverting: true },
  { id: "narrow", listed: true, width: 310 },
  { id: "rtl", listed: true, width: 360, locale: "ar" },
];
export const workingBodyState = (name: string) => states.find((state) => state.id === name) ?? states[0];
const changed = (path: string) => ({ path, index: " ", working_dir: "M" });

export function workingRepositories(state: WorkingBodyState, refreshed: boolean): ProjectRepository[] {
  const projectFiles = state.empty ? [] : [firstPath, secondPath];
  const nestedFiles = state.empty ? [] : [nestedPath, "src/app.ts"];
  return (state.listed ? [workingRoot, nestedRoot] : [workingRoot]).map((directory) => {
    const isRoot = directory === workingRoot;
    const files = isRoot ? projectFiles : nestedFiles;
    const diffStats: GitStatus["diffStats"] = {
      staged: {},
      working: Object.fromEntries(files.map((path) => [path, { insertions: path === firstPath ? refreshed ? 9 : 5 : 2, deletions: 1 }])),
    };
    return {
      directory, label: isRoot ? "working-review" : "web", isRoot, isActive: isRoot,
      read: { kind: "read" }, branch: "main", ahead: 0, behind: 0,
      files: files.map(changed), diffStats,
    };
  });
}
