import { describe, expect, test } from 'bun:test';
import type { I18nKey } from '@/lib/i18n';
import { dict as en } from '@/lib/i18n/messages/en';
import { subtaskAgentLabel } from './useOpenSubtask';

const t = (key: I18nKey) => en[key];
const catalog = [{ name: 'build', displayName: 'Race Engineer', native: true }];

describe('subtaskAgentLabel', () => {
    test('names the agent through the catalog', () => {
        expect(subtaskAgentLabel(catalog, 'build', t)).toBe('Race Engineer');
    });

    test('keeps an id the catalog does not hold, and defaults to the subagent kind', () => {
        expect(subtaskAgentLabel(catalog, 'explore', t)).toBe('explore');
        expect(subtaskAgentLabel(catalog, undefined, t)).toBe('Subagent');
        expect(subtaskAgentLabel(catalog, 'subagent', t)).toBe('Subagent');
    });
});
