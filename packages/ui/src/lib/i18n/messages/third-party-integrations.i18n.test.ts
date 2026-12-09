import { describe, expect, test } from 'bun:test';
import { thirdPartyIntegrationI18n } from './third-party-integrations.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'it', 'gl'] as const;

const requiredKeys = [
  'settings.integrations.thirdParty.actions.install',
  'settings.integrations.thirdParty.actions.update',
  'settings.integrations.thirdParty.actions.remove',
  'settings.integrations.thirdParty.status.notInstalled',
] as const;

describe('third-party integration translations', () => {
  test('provides every required key in every supported locale', () => {
    for (const locale of locales) {
      for (const key of requiredKeys) {
        expect(thirdPartyIntegrationI18n[locale][key]).toBeTruthy();
      }
    }
  });
});
