import { GUEST_SETTING_VALUE_MAX } from '@openchamber/sdk';
import { binding } from '../../native.js';
import type * as Settings from '../../../contracts/lib/guests/settings.js';

const accept = binding<(...args: [...Parameters<typeof Settings.acceptsSetting>, number]) => boolean>('spaces.acceptSetting');
const read = binding<(...args: [...Parameters<typeof Settings.extensionSettingsOf>, number]) =>
  ReturnType<typeof Settings.extensionSettingsOf>>('spaces.guestSettings');
type Entry = NonNullable<Parameters<typeof Settings.serviceSettingsOf>[0]>;
type Integration = NonNullable<Parameters<typeof Settings.serviceSettingsOf>[1]['integration']>;
const integration = binding<(values: NonNullable<Entry['settings']>, fields: NonNullable<Integration['settings']>) =>
  Record<string, string>>('spaces.guestIntegrations');

export const acceptsSetting: typeof Settings.acceptsSetting = (field, value) =>
  accept(field, value, GUEST_SETTING_VALUE_MAX);
export const extensionSettingsOf: typeof Settings.extensionSettingsOf = (entry, sections = []) =>
  read(entry, sections, GUEST_SETTING_VALUE_MAX);
export const serviceSettingsOf: typeof Settings.serviceSettingsOf = (entry, guest) => {
  const declared = integration(entry?.settings ?? {}, guest.integration?.settings ?? []);
  const { settings, secrets } = extensionSettingsOf(entry, guest.settings);
  return { ...declared, ...settings, ...secrets };
};
