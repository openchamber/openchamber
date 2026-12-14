import type { ProjectRepository } from "@/lib/projectRepositories";

const repository = (directory: string, label: string, patch: Partial<ProjectRepository> = {}): ProjectRepository => ({
  directory,
  label,
  isRoot: false,
  isActive: false,
  read: { kind: "read" },
  branch: "main",
  ahead: 0,
  behind: 0,
  files: [],
  diffStats: undefined,
  ...patch,
});

const changedFile = (path: string) => ({ path, index: "M", working_dir: " " });

export type MobileRepositoryRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  repository: ProjectRepository;
  shownCount: number;
  active: boolean;
};

export const mobileRepositoryRowStates: readonly MobileRepositoryRowState[] = [
  {
    id: "mobile-repository-rows-row-active",
    width: 360,
    direction: "ltr",
    repository: repository("/work/app", "app", { branch: "feature/login", ahead: 2, behind: 1, files: [changedFile("src/a.ts"), changedFile("src/b.ts")] }),
    shownCount: 2,
    active: true,
  },
  {
    id: "mobile-repository-rows-row-one",
    width: 360,
    direction: "ltr",
    repository: repository("/work/api", "api", { files: [changedFile("server.ts")] }),
    shownCount: 1,
    active: false,
  },
  { id: "mobile-repository-rows-row-clean", width: 360, direction: "ltr", repository: repository("/work/docs", "docs", { branch: null }), shownCount: 0, active: false },
  {
    id: "mobile-repository-rows-row-long",
    width: 220,
    direction: "ltr",
    repository: repository("/work/very-long-repository-name-for-the-billing-service", "very-long-repository-name-for-the-billing-service", {
      branch: "release/2026-12-hotfix-for-invoices",
      files: [changedFile("a.ts")],
    }),
    shownCount: 1,
    active: false,
  },
  {
    id: "mobile-repository-rows-row-rtl",
    width: 360,
    direction: "rtl",
    repository: repository("/work/site", "site", { branch: "main", behind: 3, files: [changedFile("index.html")] }),
    shownCount: 1,
    active: false,
  },
];

export type MobileRepositoryListEndState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  clean: ProjectRepository[];
  unread: ProjectRepository[];
  incomplete: boolean;
  discoveryFailed: boolean;
  followsOthers: boolean;
  activeDirectory: string;
  cleanExpanded: boolean;
};

const clean = [repository("/work/tools", "tools"), repository("/work/infra", "infra", { branch: "prod", ahead: 1 })];
const unread = [repository("/work/broken", "broken", { read: { kind: "unreadable", message: "not a git repository" } })];

export const mobileRepositoryListEndStates: readonly MobileRepositoryListEndState[] = [
  { id: "mobile-repository-rows-end-collapsed", width: 360, direction: "ltr", clean, unread, incomplete: false, discoveryFailed: false, followsOthers: true, activeDirectory: "", cleanExpanded: false },
  { id: "mobile-repository-rows-end-expanded", width: 360, direction: "ltr", clean, unread: [], incomplete: true, discoveryFailed: false, followsOthers: false, activeDirectory: "/work/infra", cleanExpanded: true },
  { id: "mobile-repository-rows-end-single", width: 360, direction: "ltr", clean: clean.slice(0, 1), unread: [], incomplete: false, discoveryFailed: true, followsOthers: false, activeDirectory: "", cleanExpanded: false },
  { id: "mobile-repository-rows-end-more-single", width: 360, direction: "ltr", clean: clean.slice(1, 2), unread: [], incomplete: false, discoveryFailed: false, followsOthers: true, activeDirectory: "", cleanExpanded: true },
  { id: "mobile-repository-rows-end-rtl", width: 360, direction: "rtl", clean, unread, incomplete: true, discoveryFailed: true, followsOthers: true, activeDirectory: "/work/tools", cleanExpanded: true },
];
