import type { SettingsDocument } from './settings-helpers.js';
import { resetUnmarkedChangesView } from './settings-changes-view.js';

export const migrateSettingsRemoveApprovedDirectories = (current: SettingsDocument) => {
  const settings = current;
  if (!Object.prototype.hasOwnProperty.call(settings, 'approvedDirectories')) {
    return { settings, changed: false };
  }
  const next = { ...settings };
  delete next.approvedDirectories;
  return { settings: next, changed: true };
};

const migrateSettingsScheduleToolFromControl = (settings: SettingsDocument) => {
  const chosen = settings.agentScheduleToolEnabled === true || settings.agentScheduleToolEnabled === false;
  if (settings.agentControlToolEnabled !== false || chosen) {
    return { settings, changed: false };
  }
  return { settings: { ...settings, agentScheduleToolEnabled: false }, changed: true };
};

export const migrateSettingsDocument = (current: SettingsDocument) => {
  const directories = migrateSettingsRemoveApprovedDirectories(current);
  const scheduleTool = migrateSettingsScheduleToolFromControl(directories.settings);
  const changesView = resetUnmarkedChangesView(scheduleTool.settings);
  return {
    settings: changesView.settings,
    changed: directories.changed || scheduleTool.changed || changesView.changed,
  };
};
