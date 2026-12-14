import type { ProjectRepository } from "@/lib/projectRepositories";

const repository = (overrides: Partial<ProjectRepository> & Pick<ProjectRepository, "directory" | "label">): ProjectRepository => ({
  isRoot: false,
  isActive: false,
  read: { kind: "read" },
  branch: "main",
  ahead: 0,
  behind: 0,
  files: [],
  diffStats: undefined,
  ...overrides,
});

const file = (path: string) => ({ path, index: "M", working_dir: " " });

export const repositoryApp = repository({
  directory: "/work/app", label: "app", isRoot: true, isActive: true, branch: "feature/sidebar-badges", ahead: 2, behind: 1,
  files: [file("src/a.ts"), file("src/b.ts"), file("README.md")],
});
export const repositoryVendor = repository({ directory: "/work/app/packages/vendor", label: "vendor", files: [file("index.ts")] });
export const repositoryDocs = repository({ directory: "/work/app/docs", label: "docs", branch: "gh-pages" });
export const repositoryTools = repository({ directory: "/work/app/tools", label: "tools", branch: null });
export const repositoryBroken = repository({
  directory: "/work/app/broken", label: "broken", read: { kind: "unreadable", message: "fatal: not a git repository (or any parent)" },
});
export const repositoryLong = repository({
  directory: "/work/app/packages/a-repository-with-a-very-long-name", label: "a-repository-with-a-very-long-name",
  branch: "feature/a-very-long-branch-name-that-truncates", files: [file("x.ts")],
});

export const repositoryBehind = repository({ directory: "/work/app/site", label: "сайт", branch: "release", behind: 3 });

export type RepositoryRowsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  kind: "row" | "list" | "end";
  shownCount?: number;
  repository?: ProjectRepository;
  expanded?: boolean;
  follows?: boolean;
  stageAll?: boolean;
  shown?: readonly ProjectRepository[];
  clean?: readonly ProjectRepository[];
  unread?: readonly ProjectRepository[];
  incomplete?: boolean;
  discoveryFailed?: boolean;
};

export const repositoryRowsStates: readonly RepositoryRowsState[] = [
  { id: "repo-row", width: 360, direction: "ltr", kind: "row", repository: repositoryApp, expanded: false },
  { id: "repo-row-expanded", width: 360, direction: "ltr", kind: "row", repository: repositoryApp, expanded: true, stageAll: true },
  { id: "repo-row-clean", width: 360, direction: "ltr", kind: "row", repository: repositoryDocs, follows: true },
  { id: "repo-row-long", width: 240, direction: "ltr", kind: "row", repository: repositoryLong, stageAll: true },
  { id: "repo-row-rtl", width: 360, direction: "rtl", kind: "row", repository: repositoryVendor, stageAll: true },
  {
    id: "repo-list", width: 360, direction: "ltr", kind: "list",
    shown: [repositoryApp, repositoryVendor], clean: [repositoryDocs, repositoryTools], unread: [repositoryBroken], incomplete: true,
  },
  { id: "repo-row-shown-count", width: 360, direction: "ltr", kind: "row", repository: repositoryApp, shownCount: 1, stageAll: true },
  { id: "repo-row-no-branch", width: 360, direction: "ltr", kind: "row", repository: repositoryTools },
  { id: "repo-list-only-clean", width: 360, direction: "ltr", kind: "list", shown: [], clean: [repositoryTools, repositoryBehind], unread: [] },
  { id: "repo-list-one-more", width: 360, direction: "ltr", kind: "list", shown: [repositoryVendor], clean: [repositoryDocs], unread: [] },
  { id: "repo-list-empty", width: 360, direction: "ltr", kind: "list", shown: [], clean: [], unread: [] },
  {
    id: "repo-list-rtl", width: 360, direction: "rtl", kind: "list",
    shown: [repositoryApp], clean: [repositoryBehind], unread: [repositoryBroken], discoveryFailed: true,
  },
  { id: "repo-end", width: 360, direction: "ltr", kind: "end", shown: [], clean: [repositoryDocs, repositoryBehind], unread: [repositoryBroken], incomplete: true },
  { id: "repo-list-failed", width: 360, direction: "ltr", kind: "list", shown: [], clean: [repositoryDocs], unread: [], discoveryFailed: true },
];
