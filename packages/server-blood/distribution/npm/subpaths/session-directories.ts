import path from 'node:path';
import { resolvePrimaryWorktreeRoot } from './lib/git/index.js';
import { createRegisteredProjectLookup } from './lib/openchamber-sessions/project-paths.js';
import { worktreeSetupOf } from './lib/projects/worktree-setup.js';
import type { WorktreeSetup } from './lib/projects/contracts.js';
import { asNonEmptyString } from './lib/shared/guards.js';
import type { SessionPayload, SessionServiceDependencies } from '../contracts/lib/openchamber-sessions/routes.js';

type Options = Pick<SessionServiceDependencies, 'chatsScope' | 'readSettingsFromDiskMigrated' | 'sanitizeProjects' | 'validateDirectoryPath' | 'readProjectSetup'>
  & { resolveWorktreeTopLevel: NonNullable<SessionServiceDependencies['resolveWorktreeTopLevel']> };
type Projects = ReturnType<SessionServiceDependencies['sanitizeProjects']>;
export type ResolvedDirectory =
  | { ok: true; directory: string; projectId?: string; projectPath?: string; chats?: boolean }
  | { ok: false; status?: number; error: string };

export const NO_WORKTREE_SETUP: Readonly<WorktreeSetup> = Object.freeze({ startCommand: '', createCommand: '', untrustedSkipped: [] });

export const createSessionDirectories = ({
  chatsScope, readSettingsFromDiskMigrated, sanitizeProjects, validateDirectoryPath, readProjectSetup, resolveWorktreeTopLevel,
}: Options) => {
  const registeredProjectPathFor = createRegisteredProjectLookup({ resolveWorktreeTopLevel, resolvePrimaryWorktreeRoot });
  const readProjects = async (): Promise<Projects> => sanitizeProjects((await readSettingsFromDiskMigrated())?.projects || []);
  const holdsChat = async (directory: string) => {
    if (!chatsScope) return false;
    const root = await validateDirectoryPath(chatsScope.root);
    if (!root.ok) return false;
    const relative = path.relative(root.directory, directory);
    return !relative.startsWith('..') && !path.isAbsolute(relative);
  };

  const resolve = async (payload: SessionPayload): Promise<ResolvedDirectory> => {
    const projectId = asNonEmptyString(payload?.projectId) || asNonEmptyString(payload?.projectID);
    if (projectId) {
      const project = (await readProjects()).find(entry => entry.id === projectId);
      if (!project?.path) return { ok: false, status: 404, error: 'Project not found' };
      const checked = await validateDirectoryPath(project.path);
      return checked.ok
        ? { ok: true, directory: checked.directory, projectId, projectPath: project.path }
        : { ok: false, status: 400, error: checked.error || 'Invalid project directory' };
    }
    const checked = await validateDirectoryPath(asNonEmptyString(payload?.directory));
    if (!checked.ok) return { ok: false, status: 400, error: checked.error || 'Invalid directory' };
    const { directory } = checked;
    if (await holdsChat(directory)) return { ok: true, directory, chats: true };
    const projects = await readProjects();
    let project = projects.find(entry => entry.path === directory);
    if (!project && projects.length > 0) {
      const { root } = await resolvePrimaryWorktreeRoot(directory);
      project = projects.find(entry => entry.path === root);
    }
    return project ? { ok: true, directory, projectId: project.id, projectPath: project.path } : { ok: true, directory };
  };

  const projectPathFor = async (directory: string) => {
    const registered = await registeredProjectPathFor(directory, await readProjects().catch(() => []));
    if (registered) return registered;
    const resolved = await resolve({ directory }).catch(() => null);
    return resolved?.ok ? resolved.projectPath ?? resolved.directory : directory;
  };

  const worktreeSetupFor = async (directory: string) => {
    if (!(readProjectSetup instanceof Function)) return NO_WORKTREE_SETUP;
    const projectPath = await projectPathFor(directory);
    const project = (await readProjects()).find(entry => entry.path === projectPath);
    return project ? worktreeSetupOf(await readProjectSetup(project.id), project.path) : NO_WORKTREE_SETUP;
  };
  return { resolve, projectPathFor, worktreeSetupFor, registeredProjectPathFor, readProjects };
};
