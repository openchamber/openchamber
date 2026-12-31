import { binding } from '../../native.js';
import { resetUnmarkedChangesView } from './settings-changes-view.js';

import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';
const migrate = binding<(doc: SettingsDocument, reset?: typeof resetUnmarkedChangesView) =>
  { settings: SettingsDocument; changed: boolean }>('preferences.migrate');

export const migrateSettingsRemoveApprovedDirectories = (doc: SettingsDocument) => migrate(doc);
export const migrateSettingsDocument = (doc: SettingsDocument) => migrate(doc, resetUnmarkedChangesView);
