import type { SettingsUpdatePayload } from '@/lib/api/types';
import type { DesktopSettings } from '@/lib/desktop';
import { isWritableSettingsKey, SETTINGS_KEYS } from '@/lib/settings/registry';

type SettingsKey = keyof DesktopSettings;
type SettingsValue = DesktopSettings[SettingsKey];

const READ_FROM_LEGACY_VALUES: ReadonlySet<SettingsKey> = new Set<SettingsKey>(['keepEarlierReplies']);

const isReadFromLegacyValue = (key: SettingsKey): boolean => READ_FROM_LEGACY_VALUES.has(key);

export const isSameSettingValue = (left: SettingsValue | undefined, right: SettingsValue | undefined): boolean => {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  return JSON.stringify(left) === JSON.stringify(right);
};

export const normalizeRemovedProjectIds = (ids: readonly string[] | undefined): string[] => {
  if (!Array.isArray(ids)) return [];
  const next: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    next.push(trimmed);
  }
  return next;
};

export const extractWritableSettingsFields = (changes: SettingsUpdatePayload): Partial<DesktopSettings> => {
  const writable: Partial<DesktopSettings> = {};
  for (const key of SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(changes, key)) continue;
    if (isWritableSettingsKey(key)) Object.assign(writable, { [key]: changes[key] });
  }
  return writable;
};

export const withoutTransientSettingsFields = (changes: SettingsUpdatePayload): Partial<DesktopSettings> => {
  const { removedProjectIds: _removed, projectAdditions: _additions, projectRemovals: _removals, ...rest } = changes;
  return rest;
};

export const mergePendingSettingsUpdate = (
  pending: SettingsUpdatePayload | null,
  writable: Partial<DesktopSettings>,
  incomingRemovedIds: readonly string[],
  serverKnown: Partial<DesktopSettings>,
  membership?: Pick<SettingsUpdatePayload, 'projectAdditions' | 'projectRemovals'>,
): SettingsUpdatePayload => {
  const mergedFields: Partial<DesktopSettings> = pending
    ? { ...withoutTransientSettingsFields(pending), ...writable }
    : { ...writable };
  const next: SettingsUpdatePayload = {};
  for (const key of SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(mergedFields, key)) continue;
    if (!isReadFromLegacyValue(key) && isSameSettingValue(mergedFields[key], serverKnown[key])) continue;
    Object.assign(next, { [key]: mergedFields[key] });
  }
  const presentIds = new Set(Array.isArray(writable.projects) ? writable.projects.map((project) => project.id) : []);
  const removedProjectIds = normalizeRemovedProjectIds([
    ...(pending?.removedProjectIds ?? []),
    ...incomingRemovedIds,
  ]).filter((id) => !presentIds.has(id));
  if (removedProjectIds.length > 0) {
    next.removedProjectIds = removedProjectIds;
    if (Array.isArray(mergedFields.projects)) next.projects = mergedFields.projects;
  }
  const additions = { ...pending?.projectAdditions, ...membership?.projectAdditions };
  const removals = { ...pending?.projectRemovals, ...membership?.projectRemovals };
  if (Array.isArray(mergedFields.projects)) {
    const finalIds = new Set(mergedFields.projects.map((project) => project.id));
    const pendingAdditions = Object.entries(additions).filter(([id]) => finalIds.has(id));
    if (pendingAdditions.length > 0) {
      next.projectAdditions = Object.fromEntries(pendingAdditions);
      next.projects = mergedFields.projects;
    }
  }
  if (Object.keys(removals).length > 0) next.projectRemovals = removals;
  return next;
};
