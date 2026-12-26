import { describe, expect, test } from 'bun:test';
import { subtaskAgentLabel } from './useOpenSubtask';

const catalog = [{ name: 'build', displayName: 'Race Engineer', native: true }];

describe('subtaskAgentLabel', () => {
    test('names the agent through the catalog', () => {
        expect(subtaskAgentLabel(catalog, 'build')).toBe('Race Engineer');
    });

    test('keeps an id the catalog does not hold, and defaults to the subagent kind', () => {
        expect(subtaskAgentLabel(catalog, 'explore')).toBe('explore');
        expect(subtaskAgentLabel(catalog, undefined)).toBe('Subagent');
        expect(subtaskAgentLabel(catalog, 'subagent')).toBe('Subagent');
    });
});
