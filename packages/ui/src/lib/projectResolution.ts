import type { ProjectEntry } from "@/lib/api/types";
import type { WorktreeMetadata } from "@/types/worktree";

import { normalizePath } from "@/lib/pathNormalization";
import { findIntegrateCheckout } from "@/lib/worktrees/integrateCheckouts";
import { spaceProjectDirectoryOf } from "@/lib/spaces/spaces-store";
export const normalizeProjectPath = normalizePath;

type DirectoryAnswers<Answer> = Map<string, Answer>;
const MAX_REMEMBERED_DIRECTORIES = 5_000;

const remember = <Answer,>(answers: DirectoryAnswers<Answer>, directory: string, answer: Answer): Answer => {
  if (answers.size >= MAX_REMEMBERED_DIRECTORIES) answers.clear();
  answers.set(directory, answer);
  return answer;
};

const answersFor = <Key extends object, Answer>(store: WeakMap<Key, Answer>, key: Key, create: () => Answer): Answer => {
  const existing = store.get(key);
  if (existing) return existing;
  const created = create();
  store.set(key, created);
  return created;
};

type WorktreeMatch = { project: ProjectEntry; matchedWorktreePathLength: number } | null;

const projectAnswers = new WeakMap<ProjectEntry[], DirectoryAnswers<ProjectEntry | null>>();
const worktreeAnswers = new WeakMap<Map<string, WorktreeMetadata[]>, WeakMap<ProjectEntry[], DirectoryAnswers<WorktreeMatch>>>();

const isAtOrUnder = (path: string, base: string): boolean => (
  path === base || (path.startsWith(base) && (base.endsWith('/') || path.charCodeAt(base.length) === 47))
);

export const resolveProjectForDirectory = (
  projects: ProjectEntry[],
  directory: string | null,
): ProjectEntry | null => {
  const nd = normalizeProjectPath(directory);
  if (!nd) return null;
  const answers = answersFor(projectAnswers, projects, () => new Map());
  const known = answers.get(nd);
  if (known !== undefined) return known;
  let best: ProjectEntry | null = null;
  for (const p of projects) {
    const pp = normalizeProjectPath(p.path);
    if (!pp) continue;
    if (!isAtOrUnder(nd, pp)) continue;
    if (!best || pp.length > (normalizeProjectPath(best.path)?.length ?? 0)) best = p;
  }
  return remember(answers, nd, best);
};

const findProjectOfWorktree = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  nd: string,
): WorktreeMatch => {
  let matchedWorktree: WorktreeMetadata | null = null;
  let matchedProjectPath: string | null = null;
  let bestLen = -1;
  for (const [projectPath, worktrees] of availableWorktreesByProject.entries()) {
    for (const wt of worktrees) {
      const wp = normalizeProjectPath(wt.path);
      if (!wp) continue;
      if (!isAtOrUnder(nd, wp)) continue;
      if (wp.length > bestLen) {
        bestLen = wp.length;
        matchedWorktree = wt;
        matchedProjectPath = normalizeProjectPath(projectPath);
      }
    }
  }
  if (!matchedWorktree) return null;
  const candidates = [normalizeProjectPath(matchedWorktree.projectDirectory), matchedProjectPath]
    .filter((v): v is string => Boolean(v));
  for (const c of candidates) {
    const exact = projects.find((p) => normalizeProjectPath(p.path) === c) ?? null;
    if (exact) return { project: exact, matchedWorktreePathLength: bestLen };
    const nested = resolveProjectForDirectory(projects, c);
    if (nested) return { project: nested, matchedWorktreePathLength: bestLen };
  }
  return null;
};

const resolveProjectFromWorktreeDirectory = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  directory: string | null,
): WorktreeMatch => {
  const nd = normalizeProjectPath(directory);
  if (!nd) return null;
  const answers = answersFor(answersFor(worktreeAnswers, availableWorktreesByProject, () => new WeakMap()), projects, () => new Map());
  const known = answers.get(nd);
  return known === undefined ? remember(answers, nd, findProjectOfWorktree(projects, availableWorktreesByProject, nd)) : known;
};

export const resolveProjectForSessionDirectory = (
  projects: ProjectEntry[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  directory: string | null,
  spaceProjectDirectory: string | null = spaceProjectDirectoryOf(directory),
): ProjectEntry | null => {
  if (spaceProjectDirectory) return resolveProjectForDirectory(projects, spaceProjectDirectory);
  for (const projectPath of findIntegrateCheckout(directory)?.projectPaths ?? []) {
    const project = resolveProjectForDirectory(projects, projectPath);
    if (project) return project;
  }
  const directProject = resolveProjectForDirectory(projects, directory);
  const worktreeResolution = resolveProjectFromWorktreeDirectory(projects, availableWorktreesByProject, directory);
  if (!directProject) return worktreeResolution?.project ?? null;
  if (!worktreeResolution) return directProject;

  const directPathLength = normalizeProjectPath(directProject.path)?.length ?? 0;
  return worktreeResolution.matchedWorktreePathLength > directPathLength
    ? worktreeResolution.project
    : directProject;
};
