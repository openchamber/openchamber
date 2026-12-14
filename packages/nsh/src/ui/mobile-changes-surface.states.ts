import type { MobileDiffData } from "@/apps/MobileDiffDetail";
import type { MobileChangesRepository } from "@/apps/useMobileWorkingChanges";
import type { GitStatus } from "@/lib/api/types";

type Scenario = "no-directory" | "checking" | "unreadable" | "discovery-pending" | "discovery-failed" | "no-repositories" | "clean" | "working" | "working-detail" | "nested-detail" | "missing-file" | "commit-empty" | "closing";
export type ChangesState = {
  scenario: Scenario;
  width: number;
  direction?: "rtl";
};

export const mobileChangesSurfaceStates: readonly ChangesState[] = [
  { scenario: "no-directory", width: 320 },
  { scenario: "checking", width: 320 },
  { scenario: "unreadable", width: 320 },
  { scenario: "discovery-pending", width: 320 },
  { scenario: "discovery-failed", width: 320 },
  { scenario: "no-repositories", width: 320 },
  { scenario: "clean", width: 320 },
  { scenario: "working", width: 300 },
  { scenario: "working-detail", width: 320 },
  { scenario: "nested-detail", width: 340, direction: "rtl" },
  { scenario: "missing-file", width: 320 },
  { scenario: "commit-empty", width: 320 },
  { scenario: "closing", width: 320 },
];

export const changesID = (state: ChangesState) => `mobile-changes-surface-${state.scenario}`;
export const fixturePath = "src/документ.ts";
export const fixtureDiff: MobileDiffData = { original: "export const value = 1;\n", modified: "export const value = 2;\n" };
export const fixtureHeight = 490;

export function changesInputs({ scenario }: ChangesState) {
  const rootDirectory = scenario === "no-directory" ? "" : `/fixture/${scenario}`;
  const directory = scenario === "nested-detail" ? `${rootDirectory}/packages/client` : rootDirectory;
  const isGitRepo = scenario === "checking" || !directory ? null : !["discovery-pending", "discovery-failed", "no-repositories", "unreadable"].includes(scenario);
  const files = ["working", "working-detail", "nested-detail"].includes(scenario)
    ? [{ path: fixturePath, index: " ", working_dir: "M" }] : [];
  const status: GitStatus = {
    current: "main", tracking: null, ahead: 0, behind: 0, files, isClean: files.length === 0,
    diffStats: { staged: {}, working: {} },
  };
  const repository: MobileChangesRepository = {
    rootIsGitRepo: isGitRepo,
    gitDirectory: isGitRepo ? directory : null,
    nestedRepos: scenario === "discovery-pending" ? undefined : scenario === "discovery-failed" ? null : directory !== rootDirectory ? [directory] : [],
    nestedRepoSelection: directory !== rootDirectory ? directory : null,
    repositoryOptions: isGitRepo ? [directory] : null,
    repositoriesKnown: isGitRepo !== null && scenario !== "discovery-pending",
    unreadable: scenario === "unreadable" ? { directory, message: "Repository access denied" } : null,
  };
  const initialDiff = ["working-detail", "nested-detail", "missing-file"].includes(scenario)
    ? { staged: false, path: directory === rootDirectory ? fixturePath : `${directory}/${fixturePath}` } : null;
  const initialCommit = scenario === "commit-empty" ? { scope: "commit" as const, directory } : null;
  return { rootDirectory, directory, isGitRepo, status, repository, initialDiff, initialCommit, closing: scenario === "closing" };
}
