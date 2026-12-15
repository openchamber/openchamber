import { createProjectIdFromPath, projectPathFromId } from '../projects/project-id.js';
import { isNumber, isString } from '../shared/object-guards.js';
import type { SettingsDocument } from './settings-helpers.js';
import type { SettingsProject } from './settings-normalization-runtime.js';

export interface SettingsMergeOptions {
  removedProjectIds?: readonly string[];
}

const REMOVED_PROJECT_IDS_MAX = 1000;
const PROJECT_ID_MAX_LENGTH = 4096;

const isRecord = (value: SettingsDocument[string]): value is Record<string, SettingsDocument[string]> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const isProjectRecord = (value: SettingsDocument[string]): value is SettingsProject => (
  isRecord(value) && isString(value.id) && value.id.length > 0 && isString(value.path) && value.path.length > 0
);

const isFiniteTimestamp = (value: SettingsDocument[string]): value is number => (
  isNumber(value) && Number.isFinite(value) && value >= 0
);

export const sanitizeRemovedProjectIds = (value: SettingsDocument[string]): string[] => {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isString(entry)) continue;
    const trimmed = entry.trim();
    if (!trimmed || trimmed.length > PROJECT_ID_MAX_LENGTH || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (result.length >= REMOVED_PROJECT_IDS_MAX) break;
  }
  return result;
};

const toProjectList = (
  raw: SettingsDocument[string],
  sanitizeProjects: (input: SettingsDocument[string]) => SettingsProject[] | undefined,
): SettingsProject[] => {
  if (!Array.isArray(raw)) return [];
  const sanitized = sanitizeProjects(raw);
  return (sanitized ?? raw).filter(isProjectRecord);
};

const mergeProjectEntry = (stored: SettingsProject | undefined, incoming: SettingsProject): SettingsProject => {
  if (!stored) return incoming;
  const merged: SettingsProject = { ...incoming };
  if (isFiniteTimestamp(stored.addedAt)) {
    merged.addedAt = stored.addedAt;
  }
  if (isFiniteTimestamp(stored.lastOpenedAt)) {
    merged.lastOpenedAt = isFiniteTimestamp(merged.lastOpenedAt)
      ? Math.max(stored.lastOpenedAt, merged.lastOpenedAt)
      : stored.lastOpenedAt;
  }
  if (merged.iconImage === undefined && stored.iconImage) {
    merged.iconImage = stored.iconImage;
  } else if (merged.iconImage && stored.iconImage && stored.iconImage.updatedAt > merged.iconImage.updatedAt) {
    merged.iconImage = stored.iconImage;
  }
  return merged;
};

const canonicalProjectPath = (
  projectPath: string,
  sanitizeProjects: (input: SettingsDocument[string]) => SettingsProject[] | undefined,
): string => {
  const sanitized = sanitizeProjects([{ id: 'removed-path', path: projectPath }]);
  const resolved = sanitized?.[0]?.path;
  return isString(resolved) && resolved.length > 0 ? resolved : projectPath;
};

const isRemovedProject = (
  entry: SettingsProject,
  removedIds: ReadonlySet<string>,
  removedPaths: ReadonlySet<string>,
): boolean => {
  if (removedIds.has(entry.id)) return true;
  if (removedPaths.has(entry.path)) return true;
  const canonicalId = createProjectIdFromPath(entry.path);
  return Boolean(canonicalId && removedIds.has(canonicalId));
};

export const mergePersistedProjects = (
  current: SettingsDocument,
  next: SettingsDocument,
  changes: SettingsDocument,
  sanitizeProjects: (input: SettingsDocument[string]) => SettingsProject[] | undefined,
  options?: SettingsMergeOptions,
): void => {
  const removedIds = new Set(sanitizeRemovedProjectIds(options?.removedProjectIds));
  if (!Array.isArray(current.projects)) return;
  if (!Array.isArray(changes.projects) && removedIds.size === 0) return;

  const removedPaths = new Set<string>();
  for (const removedId of removedIds) {
    const removedPath = projectPathFromId(removedId);
    if (removedPath) removedPaths.add(canonicalProjectPath(removedPath, sanitizeProjects));
  }

  const stored = toProjectList(current.projects, sanitizeProjects);
  if (!Array.isArray(changes.projects)) {
    next.projects = stored.filter((entry) => !isRemovedProject(entry, removedIds, removedPaths));
    return;
  }

  const incoming = changes.projects.filter(isProjectRecord);
  const storedById = new Map<string, SettingsProject>();
  const storedByPath = new Map<string, SettingsProject>();
  for (const entry of stored) {
    storedById.set(entry.id, entry);
    storedByPath.set(entry.path, entry);
  }

  const result = incoming.map((entry) => mergeProjectEntry(storedById.get(entry.id) ?? storedByPath.get(entry.path), entry));
  const presentIds = new Set(result.map((entry) => entry.id));
  const presentPaths = new Set(result.map((entry) => entry.path));

  for (const [index, entry] of stored.entries()) {
    if (presentIds.has(entry.id) || presentPaths.has(entry.path) || isRemovedProject(entry, removedIds, removedPaths)) continue;
    let insertAfter = -1;
    for (const candidate of stored.slice(0, index)) {
      const position = result.findIndex((item) => item.id === candidate.id || item.path === candidate.path);
      if (position > insertAfter) insertAfter = position;
    }
    result.splice(insertAfter + 1, 0, entry);
    presentIds.add(entry.id);
    presentPaths.add(entry.path);
  }

  next.projects = result;
};
