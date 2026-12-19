import { describe, expect, test } from 'bun:test';

import { agentLabel } from './agentLabel';
import { dict as en } from './i18n/messages/en';
import { dict as uk } from './i18n/messages/uk';
import type { I18nKey } from './i18n/store';

const english = (key: I18nKey) => en[key];
const ukrainian = (key: I18nKey) => uk[key];

describe('agentLabel', () => {
    test('prefers the display name', () => {
        expect(agentLabel({ name: 'code-reviewer', displayName: 'Code Reviewer' }, ukrainian)).toBe('Code Reviewer');
        expect(agentLabel({ name: 'build', displayName: 'My Builder' }, ukrainian)).toBe('My Builder');
    });

    test('falls back to the capitalized id when the display name is blank', () => {
        expect(agentLabel({ name: 'reviewer', displayName: '  ' }, english)).toBe('Reviewer');
    });

    test('translates built-in display names without changing the selected id', () => {
        const build = { name: 'build', displayName: 'Build', native: true };
        expect(agentLabel(build, english)).toBe('Build');
        expect(agentLabel(build, ukrainian)).toBe('Розробка');
        expect(build.name).toBe('build');
        expect(agentLabel({ name: 'plan', displayName: 'plan', native: true }, ukrainian)).toBe('Планування');
    });

    test('translates a built-in name only for an agent confirmed as built-in', () => {
        expect(agentLabel({ name: 'explore', displayName: 'Explore', native: true }, ukrainian)).toBe('Дослідження');
        expect(agentLabel({ name: 'explore', displayName: 'Explore', native: false }, ukrainian)).toBe('Explore');
        expect(agentLabel({ name: 'build', displayName: 'build' }, ukrainian)).toBe('build');
    });
});
