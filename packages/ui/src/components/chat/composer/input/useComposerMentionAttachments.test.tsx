import { expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useComposerMentionAttachments } from './useComposerMentionAttachments';

const attachedPaths = (text: string, mentions: string[]) => {
    let paths: Array<string | undefined> = [];
    const Harness = () => {
        // SAFETY: extracting mentions reads only the members these fakes provide.
        const dependencies: Parameters<typeof useComposerMentionAttachments>[0] = {
            language: { knownAgentNamesRef: { current: new Set() }, setConfirmedMentionsRevision: () => undefined } as never,
            draftText: { confirmedMentionsRef: { current: new Set(mentions) }, composerText: { get: () => text, subscribe: () => () => undefined } } as never,
            mentionPaths: { chatSearchDirectory: 'C:/project', homeDirectory: '/home/me' },
            sessionScope: { inputMode: 'normal', isBtwActive: false } as never,
            selection: { agents: [] } as never,
        };
        paths = useComposerMentionAttachments(dependencies).extractInlineFileMentions(text, new Map(), []).attachments.map((file) => file.serverPath);
        return null;
    };
    renderToStaticMarkup(<Harness />);
    return paths;
};

test('a Windows folder outside the project keeps its own path', () => {
    expect(attachedPaths('see @D:/My Photos and @src', ['D:/My Photos', 'src'])).toEqual(['D:/My Photos', 'C:/project/src']);
});

test('a home-relative mention expands to the home folder on the server', () => {
    expect(attachedPaths('see @~/notes/today.md', ['~/notes/today.md'])).toEqual(['/home/me/notes/today.md']);
});

test('relative mentions resolve against the project directory', () => {
    expect(attachedPaths('see @./src/api/retry.ts and @../shared/notes.md', ['./src/api/retry.ts', '../shared/notes.md'])).toEqual(['C:/project/src/api/retry.ts', 'C:/shared/notes.md']);
});
