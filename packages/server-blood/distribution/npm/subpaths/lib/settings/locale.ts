export async function readPersistedLocale(runtime: { readSettingsFromDisk(): Promise<{ locale?: unknown }> }) {
  const { locale } = await runtime.readSettingsFromDisk();
  return locale === undefined || typeof locale === 'string' ? locale : '';
}
