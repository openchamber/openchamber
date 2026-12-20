import { useUIStore } from '@/stores/useUIStore';

import { parseBoolean, parseOneOf } from './parsers';
import type { SettingsFieldSpec } from './registry';

const parseMode = parseOneOf(['flat', 'tree']);

const modeField: SettingsFieldSpec<'flat' | 'tree'> = {
  scope: 'profile',
  parse: (value, raw) => {
    const mode = parseMode(value, raw);
    const isOldDefault = mode === 'flat' && parseBoolean(raw.gitChangesViewModeExplicit, raw) === undefined;
    return isOldDefault ? undefined : mode;
  },
  ui: {
    read: () => useUIStore.getState().gitChangesViewMode,
    write: (value, snapshot) => useUIStore.setState({
      gitChangesViewMode: value,
      gitChangesViewModeExplicit: snapshot.gitChangesViewModeExplicit === true,
    }),
    autoSave: true,
  },
};

const explicitField: SettingsFieldSpec<boolean> = {
  scope: 'profile',
  parse: (value, raw) => parseBoolean(value, raw) ?? (raw.gitChangesViewMode === 'tree' ? true : undefined),
  ui: {
    read: () => useUIStore.getState().gitChangesViewModeExplicit,
    write: (value) => useUIStore.setState({ gitChangesViewModeExplicit: value }),
    autoSave: true,
  },
};

export const CHANGES_VIEW_FIELDS = {
  gitChangesViewMode: modeField,
  gitChangesViewModeExplicit: explicitField,
};
