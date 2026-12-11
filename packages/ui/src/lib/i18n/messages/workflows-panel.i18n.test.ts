import { describe, expect, test } from 'bun:test';

import { workflowsPanelI18n } from './workflows-panel.i18n';

const locales = ['de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;
// Words several languages use themselves: "Details", "Session", "Script", "Runs", "No", "optional".
const SAME_WORD_KEYS = new Set([
  'workflows.panel.result.details',
  'workflows.panel.args.optional',
  'workflows.panel.args.no',
  'workflows.panel.run.session',
  'workflows.panel.savedPage.script',
  'workflows.panel.savedPage.runs',
  'workflows.panel.progress.script',
]);

describe('workflows panel translations', () => {
  test('provides every key in every supported locale, translated', () => {
    const english: Record<string, string> = workflowsPanelI18n.en;
    const keys = Object.keys(english);
    for (const locale of locales) {
      const translated: Record<string, string> = workflowsPanelI18n[locale];
      expect(Object.keys(translated).sort()).toEqual(keys.slice().sort());
      for (const key of keys) {
        expect(translated[key]?.trim()).toBeTruthy();
        if (!SAME_WORD_KEYS.has(key)) expect(translated[key]).not.toBe(english[key]);
        for (const placeholder of english[key].match(/\{\w+\}/g) ?? []) expect(translated[key]).toContain(placeholder);
      }
    }
  });
});
