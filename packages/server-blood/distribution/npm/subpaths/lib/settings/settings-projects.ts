import { binding } from '../../native.js';
import { createProjectIdFromPath as idFor, projectPathFromId as decode } from '../projects/project-id.js';
import type * as API from '../../../contracts/lib/settings/settings-projects.js';
import type { SettingsProject } from '../../../contracts/lib/settings/settings-normalization-runtime.js';
export type { SettingsMergeOptions } from '../../../contracts/lib/settings/settings-projects.js';

type Versions = ReturnType<typeof API.readProjectRemovalVersions>;
type Edits = { ids: Set<string>; paths: Set<string>; additions: Map<string, number>; removals: Map<string, number> };
const versions = binding<(value: unknown, path: typeof decode, positive: boolean) => Versions>('settings.versions');
const merge = binding<(stored: unknown, incoming: unknown, versions: Versions, revision: number,
  createId: typeof idFor, edits: Edits) => SettingsProject[]>('settings.mergeProjects');
const latest = (values: Versions) => Object.values(values).reduce((a, b) => Math.max(a, b), 0);
export const sanitizeRemovedProjectIds = binding<typeof API.sanitizeRemovedProjectIds>('settings.removed');
export const readProjectRemovalVersions: typeof API.readProjectRemovalVersions = input => versions(input, decode, true);
export const projectWithMembershipVersion: typeof API.projectWithMembershipVersion = (project, values) => {
  const membershipVersion = values[idFor(project.path)];
  return membershipVersion ? { ...project, membershipVersion } : project;
};
export const readProjectMembershipChanges: typeof API.readProjectMembershipChanges = settings => ({
  removedProjectIds: sanitizeRemovedProjectIds(settings.removedProjectIds),
  projectAdditions: versions(settings.projectAdditions, decode, false),
  projectRemovals: versions(settings.projectRemovals, decode, false),
});
export const projectMembershipPaths: typeof API.projectMembershipPaths = settings => {
  const { removedProjectIds, projectAdditions, projectRemovals } = readProjectMembershipChanges(settings);
  return [...removedProjectIds, ...Object.keys(projectAdditions), ...Object.keys(projectRemovals)]
    .map(decode).filter(Boolean).map(path => ({ path }));
};
export const withProjectMembership: typeof API.withProjectMembership = (response, settings) => {
  const values = readProjectRemovalVersions(settings.projectRemovalVersions);
  return {
    ...response,
    ...(response.projects && { projects: response.projects.map(row => projectWithMembershipVersion(row, values)) }),
    projectMembershipRevision: latest(values),
  };
};
export const mergePersistedProjects: typeof API.mergePersistedProjects = (current, next, changes, sanitize, options) => {
  const ids = new Set(sanitizeRemovedProjectIds(options?.removedProjectIds));
  if (!Array.isArray(changes.projects) && !ids.size && !Object.keys(options?.projectRemovals ?? {}).length) return;
  const canonical = (path: string) => {
    const resolved = sanitize([{ id: 'removed-path', path }])?.[0]?.path;
    return typeof resolved === 'string' && resolved ? resolved : path;
  };
  const paths = new Set([...ids].map(decode).filter(Boolean).map(canonical));
  const stored = Array.isArray(current.projects) ? sanitize(current.projects) ?? current.projects : [];
  const values = readProjectRemovalVersions(current.projectRemovalVersions);
  const revisions = (entries: Versions = {}) => new Map(Object.entries(entries).map(([id, n]) => [idFor(canonical(decode(id))), n]));
  next.projects = merge(stored, changes.projects, values, latest(values), idFor, {
    ids, paths, additions: revisions(options?.projectAdditions), removals: revisions(options?.projectRemovals),
  });
  if (Object.keys(values).length) next.projectRemovalVersions = values;
};
