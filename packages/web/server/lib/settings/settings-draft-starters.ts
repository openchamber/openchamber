import { isBoolean, isRecord, isString } from '../shared/object-guards.js';
import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';

export const sanitizeDraftStarters = (candidate: SettingsDocument, result: SanitizedSettings) => {
  if (Array.isArray(candidate.draftStarters)) {
    const seenStarters = new Set();
    const starters: { type: 'command' | 'skill'; name: string }[] = [];
    for (const entry of candidate.draftStarters) {
      if (!isRecord(entry)) continue;
      const type = entry.type === 'command' || entry.type === 'skill' ? entry.type : null;
      const name = isString(entry.name) ? entry.name.trim() : '';
      if (!type || !name) continue;
      const key = `${type}:${name}`;
      if (seenStarters.has(key)) continue;
      seenStarters.add(key);
      starters.push({ type, name });
    }
    result.draftStarters = starters;
  }
  if (isBoolean(candidate.draftStartersVisible)) {
    result.draftStartersVisible = candidate.draftStartersVisible;
  }
  if (isBoolean(candidate.draftStartersCraftGoalAdded)) {
    result.draftStartersCraftGoalAdded = candidate.draftStartersCraftGoalAdded;
  }
  if (isBoolean(candidate.draftStartersScheduleTaskAdded)) {
    result.draftStartersScheduleTaskAdded = candidate.draftStartersScheduleTaskAdded;
  }
};
