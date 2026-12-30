import type { NotificationInboxFilter } from '@/lib/notificationInboxFilter';
import { useUIStore } from '@/stores/useUIStore';
import { parseBoolean, parseNotificationInboxFilterSetting } from './parsers';
import type { SettingsFieldSpec } from './registry';

const soundEnabledField: SettingsFieldSpec<boolean> = {
  scope: 'profile',
  parse: parseBoolean,
  ui: {
    read: () => useUIStore.getState().notificationSoundEnabled,
    write: (value) => useUIStore.getState().setNotificationSoundEnabled(value),
    autoSave: true,
  },
};

const inboxEnabledField: SettingsFieldSpec<boolean> = {
  scope: 'profile',
  parse: parseBoolean,
  ui: {
    read: () => useUIStore.getState().notificationInboxEnabled,
    write: (value) => useUIStore.getState().setNotificationInboxEnabled(value),
    autoSave: true,
  },
};

const inboxFilterField: SettingsFieldSpec<NotificationInboxFilter> = {
  scope: 'profile',
  parse: parseNotificationInboxFilterSetting,
  ui: {
    read: () => useUIStore.getState().notificationInboxFilter,
    write: (value) => useUIStore.getState().setNotificationInboxFilter(value),
    autoSave: true,
  },
};

export const NOTIFICATION_INBOX_TOGGLE_FIELDS = {
  notificationSoundEnabled: soundEnabledField,
  notificationInboxEnabled: inboxEnabledField,
};

export const NOTIFICATION_INBOX_FILTER_FIELDS = {
  notificationInboxFilter: inboxFilterField,
};
