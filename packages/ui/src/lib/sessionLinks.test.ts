import { describe, expect, test } from 'bun:test';

import { bareSessionId, buildSessionTargetLink, isSessionDeepLink, parseSessionLink } from './sessionLinks';

describe('bareSessionId', () => {
    test('reads an id alone, with whitespace around it', () => {
        expect(bareSessionId('ses_a1-B')).toBe('ses_a1-B');
        expect(bareSessionId('  ses_a\r\n')).toBe('ses_a');
    });

    test('refuses anything more than the id', () => {
        for (const text of ['', 'ses_', '/ses_a', 'see ses_a', 'ses_a ses_b', '`ses_a`', `ses_${'a'.repeat(125)}`, 'openchamber://session/ses_a']) {
            expect(bareSessionId(text)).toBeNull();
        }
    });
});

describe('buildSessionTargetLink', () => {
    test('builds the native deep link', () => {
        expect(buildSessionTargetLink('ses_a', 'msg_1', { kind: 'deep-link' })).toBe('openchamber://session/ses_a?message=msg_1');
    });

    test('builds the web link on this page, keeping its path', () => {
        expect(buildSessionTargetLink('ses_a', 'msg_1', { kind: 'web', origin: 'https://chamber.example', pathname: '/oc/' }))
            .toBe('https://chamber.example/oc/?session=ses_a&message=msg_1');
    });

    test('builds a whole-session link in either form', () => {
        expect(buildSessionTargetLink('ses_a', null, { kind: 'deep-link' })).toBe('openchamber://session/ses_a');
        expect(buildSessionTargetLink('ses_a', null, { kind: 'web', origin: 'https://chamber.example', pathname: '/oc/' }))
            .toBe('https://chamber.example/oc/?session=ses_a');
    });

    test('refuses identifiers outside the link alphabet', () => {
        expect(buildSessionTargetLink('ses a', 'msg_1', { kind: 'deep-link' })).toBeNull();
        expect(buildSessionTargetLink('ses_a', 'msg"]', { kind: 'deep-link' })).toBeNull();
    });
});

describe('parseSessionLink', () => {
    test('reads native session and message links', () => {
        expect(parseSessionLink('openchamber://session/ses_a?message=msg_1', [])).toEqual({ sessionId: 'ses_a', messageId: 'msg_1' });
        expect(parseSessionLink('openchamber://session/ses_a', [])).toEqual({ sessionId: 'ses_a', messageId: null });
    });

    test('reads web links only on an address of this instance', () => {
        const href = 'https://chamber.example/?session=ses_a&message=msg_1';
        expect(parseSessionLink(href, ['https://chamber.example'])).toEqual({ sessionId: 'ses_a', messageId: 'msg_1' });
        // The desktop page lives on its own scheme; the connected instance's address counts too.
        expect(parseSessionLink(href, ['openchamber-ui://app', 'https://chamber.example'])).toEqual({ sessionId: 'ses_a', messageId: 'msg_1' });
        expect(parseSessionLink(href, ['https://other.example'])).toBeNull();
        expect(parseSessionLink(href, [])).toBeNull();
    });

    test('reads a link that is just a session id', () => {
        expect(parseSessionLink('ses_efdbcde57ffeWPNoQ8p0LyWi3X', [])).toEqual({ sessionId: 'ses_efdbcde57ffeWPNoQ8p0LyWi3X', messageId: null });
        expect(parseSessionLink('/ses_a', [])).toEqual({ sessionId: 'ses_a', messageId: null });
        expect(parseSessionLink('docs/ses_a', [])).toBeNull();
        expect(parseSessionLink('ses_a.md', [])).toBeNull();
        expect(isSessionDeepLink('ses_a')).toBe(false);
    });

    test('ignores other routes and malformed IDs', () => {
        expect(parseSessionLink('openchamber://connect?v=2&p=x', [])).toBeNull();
        expect(parseSessionLink('openchamber://session/ses_a/extra', [])).toBeNull();
        expect(parseSessionLink('openchamber://session/ses_a?message=bad%22', [])).toBeNull();
        expect(parseSessionLink('not a url', [])).toBeNull();
    });

    test('recognises only session deep links as keepable chat links', () => {
        expect(isSessionDeepLink('openchamber://session/ses_a?message=msg_1')).toBe(true);
        expect(isSessionDeepLink('openchamber://connect?v=2')).toBe(false);
        expect(isSessionDeepLink('https://chamber.example/?session=ses_a')).toBe(false);
    });
});
