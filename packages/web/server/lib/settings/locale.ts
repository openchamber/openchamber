import { isString } from '../shared/object-guards.js';

export interface PersistedLocaleSettings {
  locale?: unknown;
}

export const readPersistedLocale = async (runtime: {
  readSettingsFromDisk: () => Promise<PersistedLocaleSettings>;
}): Promise<string | undefined> => {
  const locale = (await runtime.readSettingsFromDisk()).locale;
  if (isString(locale)) return locale;
  return locale === undefined ? undefined : '';
};
