import { describe, expect, test } from 'bun:test';

import { agentLabel, agentLabelById } from './agentLabel';

describe('agentLabel', () => {
    test('prefers the display name', () => {
        expect(agentLabel({ name: 'code-reviewer', displayName: 'Code Reviewer' })).toBe('Code Reviewer');
        expect(agentLabel({ name: 'build', displayName: 'My Builder' })).toBe('My Builder');
    });

    test('falls back to the capitalized id when the display name is blank', () => {
        expect(agentLabel({ name: 'reviewer', displayName: '  ' })).toBe('Reviewer');
    });

    test('keeps the built-in display names as the runtime provides them', () => {
        for (const [name, displayName] of [
            ['build', 'Build'],
            ['plan', 'Plan'],
            ['general', 'General'],
            ['explore', 'Explore'],
        ] as const) {
            expect(agentLabel({ name, displayName })).toBe(displayName);
        }
    });

    test('capitalizes a built-in id when the display name only repeats it', () => {
        expect(agentLabel({ name: 'plan', displayName: 'plan', native: true })).toBe('Plan');
        expect(agentLabel({ name: 'explore', displayName: 'explore', native: true })).toBe('Explore');
    });

    test('keeps a user-configured agent name that matches a built-in id', () => {
        expect(agentLabel({ name: 'explore', displayName: 'explore', native: false })).toBe('explore');
    });
});

describe('agentLabelById', () => {
    const catalog = [
        { name: 'build', displayName: 'Race Engineer', native: true },
        { name: 'reviewer', displayName: 'Code Reviewer' },
    ];

    test('labels a runtime id with the catalog display name', () => {
        expect(agentLabelById(catalog, 'build')).toBe('Race Engineer');
        expect(agentLabelById(catalog, 'reviewer')).toBe('Code Reviewer');
    });

    test('keeps an id the catalog does not hold exactly as written', () => {
        expect(agentLabelById(catalog, 'plan')).toBe('plan');
        expect(agentLabelById(catalog, 'incident-Triage')).toBe('incident-Triage');
    });

    test('uses the built-in id until its catalog arrives, then lets the catalog name win', () => {
        expect(agentLabelById([], 'build')).toBe('build');
        expect(agentLabelById([], 'incident')).toBe('incident');
        expect(agentLabelById(catalog, 'build')).toBe('Race Engineer');
    });
});
