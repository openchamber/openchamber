import type { GitStatus } from "@/lib/api/types";
import type { ProjectRepository, RepositoryDiscovery, RepositoryRead } from "@/lib/projectRepositories";

import type { MobileChangesRepository } from "./use-mobile-working-changes";

export type UseMobileWorkingChangesFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  rootDirectory: string;
  activeDirectory: string;
  activeStatus: GitStatus | null;
  repository: MobileChangesRepository;
};

const ROOT = "/workspace/monorepo";

type StatusFile = GitStatus["files"][number];

const file = (path: string, index: string, working_dir: string): StatusFile => ({ path, index, working_dir });

const APP_FILES = [file("src/main.ts", "M", " "), file("README.md", " ", "M"), file("notes/todo.md", "?", "?")];
const API_FILES = [file("server.ts", " ", "M")];

const status = (current: string, files: StatusFile[] = APP_FILES): GitStatus => ({ current, tracking: null, ahead: 1, behind: 0, files, isClean: files.length === 0 });

const repo = (name: string, read: RepositoryRead = { kind: "read" }, isRoot = false, files: StatusFile[] = []): ProjectRepository => ({
  directory: isRoot ? ROOT : `${ROOT}/${name}`,
  label: name,
  isRoot,
  isActive: false,
  read,
  branch: "main",
  ahead: 0,
  behind: 0,
  files,
  diffStats: undefined,
});

const owner = (extra: {
  rootIsGitRepo: boolean | null;
  repositories?: ProjectRepository[];
  withFiles?: ProjectRepository[];
  withoutChanges?: ProjectRepository[];
  withoutCleanRead?: ProjectRepository[];
  discovery?: RepositoryDiscovery;
  nestedRepos?: string[];
}): MobileChangesRepository => ({
  rootIsGitRepo: extra.rootIsGitRepo,
  gitDirectory: ROOT,
  nestedRepos: extra.nestedRepos,
  nestedRepoSelection: null,
  repositoryOptions: [],
  repositoriesKnown: true,
  unreadable: null,
  repositories: extra.repositories,
  withFiles: extra.withFiles,
  withoutChanges: extra.withoutChanges,
  withoutCleanRead: extra.withoutCleanRead,
  discovery: extra.discovery,
});

const app = repo("app", { kind: "read" }, false, APP_FILES);
const api = repo("api", { kind: "read" }, false, API_FILES);
const docs = repo("docs");
const broken = repo("broken", { kind: "failed" });

export const useMobileWorkingChangesStates: readonly UseMobileWorkingChangesFixtureState[] = [
  { id: "use-mobile-working-changes-single", width: 390, direction: "ltr", rootDirectory: ROOT, activeDirectory: ROOT, activeStatus: status("main"), repository: owner({ rootIsGitRepo: true, repositories: [repo("monorepo", { kind: "read" }, true, APP_FILES)] }) },
  { id: "use-mobile-working-changes-no-status", width: 390, direction: "ltr", rootDirectory: ROOT, activeDirectory: ROOT, activeStatus: null, repository: owner({ rootIsGitRepo: true }) },
  {
    id: "use-mobile-working-changes-several",
    width: 390,
    direction: "ltr",
    rootDirectory: ROOT,
    activeDirectory: app.directory,
    activeStatus: status("main"),
    repository: owner({ rootIsGitRepo: false, repositories: [app, api], withFiles: [app, api], discovery: { kind: "listed", completeness: "complete" } }),
  },
  {
    id: "use-mobile-working-changes-clean-and-unread",
    width: 390,
    direction: "ltr",
    rootDirectory: ROOT,
    activeDirectory: app.directory,
    activeStatus: status("main"),
    repository: owner({ rootIsGitRepo: false, repositories: [app, docs, broken], withFiles: [app], withoutChanges: [docs], withoutCleanRead: [broken], discovery: { kind: "listed", completeness: "incomplete" } }),
  },
  {
    id: "use-mobile-working-changes-picks-by-hand",
    width: 390,
    direction: "ltr",
    rootDirectory: ROOT,
    activeDirectory: ROOT,
    activeStatus: null,
    repository: owner({ rootIsGitRepo: false, repositories: [app], withFiles: [app], discovery: { kind: "listed", completeness: "complete" } }),
  },
  {
    id: "use-mobile-working-changes-discovery-failed",
    width: 390,
    direction: "ltr",
    rootDirectory: ROOT,
    activeDirectory: app.directory,
    activeStatus: status("main"),
    repository: owner({ rootIsGitRepo: true, repositories: [app], withFiles: [app], discovery: { kind: "failed" } }),
  },
  { id: "use-mobile-working-changes-nested", width: 390, direction: "ltr", rootDirectory: ROOT, activeDirectory: `${ROOT}/packages/tool`, activeStatus: status("dev", API_FILES), repository: owner({ rootIsGitRepo: true }) },
  {
    id: "use-mobile-working-changes-narrow",
    width: 200,
    direction: "ltr",
    rootDirectory: ROOT,
    activeDirectory: app.directory,
    activeStatus: status("main"),
    repository: owner({ rootIsGitRepo: false, repositories: [app, api], withFiles: [app, api], discovery: { kind: "listed", completeness: "complete" } }),
  },
  {
    id: "use-mobile-working-changes-rtl",
    width: 390,
    direction: "rtl",
    rootDirectory: ROOT,
    activeDirectory: app.directory,
    activeStatus: status("main"),
    repository: owner({ rootIsGitRepo: false, repositories: [app, api], withFiles: [app, api], discovery: { kind: "listed", completeness: "complete" } }),
  },
];

export const USE_MOBILE_WORKING_CHANGES_UK = "use-mobile-working-changes-uk";

export const isStagedFixtureFile = (entry: StatusFile): boolean => Boolean(entry.index.trim() && entry.index.trim() !== "?");
export const isWorkingFixtureFile = (entry: StatusFile): boolean => Boolean(entry.working_dir.trim()) || entry.index.trim() === "?";
