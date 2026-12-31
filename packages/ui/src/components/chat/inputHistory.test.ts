import { describe, expect, test } from 'bun:test';

import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useInputStore } from '@/sync/input-store';
import { createInputHistorySubmission, type InputHistoryAttachment, type InputHistoryEntry } from '@/stores/useInputHistoryStore';

import {
  buildChatInputHistorySubmissions,
  buildComposerHistoryValues,
  buildInputHistoryNavigatorIdentity,
  mapInputHistoryEntriesToValues,
  mergeSessionInputHistory,
} from './inputHistory';

const ATTACHMENT: AttachedFile = {
  id: 'file-1',
  file: new File(['hello'], 'notes.txt', { type: 'text/plain' }),
  dataUrl: 'file:///repo/notes.txt',
  mimeType: 'text/plain',
  filename: 'notes.txt',
  size: 5,
  source: 'local',
  serverPath: '/repo/notes.txt',
};

describe('buildChatInputHistorySubmissions', () => {
  test('recalls queued pages in place without saving their document or send marker', () => {
    const page = { kind: 'shared-page' as const, marker: '[Page aaaa1234]', receivedId: 'rp_1', title: 'Plan', host: 'relay.test', opened: true };
    const submissions = buildChatInputHistorySubmissions({
      inputMode: 'normal',
      queuedMessages: [{
        content: 'Read [Page aaaa1234] please',
        context: [{ kind: 'context', text: 'private document', metadata: { openchamberContext: page } }],
      }],
      composerText: '', composerAttachments: [], includeComposer: false,
    });
    const [value] = mapInputHistoryEntriesToValues((submissions ?? []).map((entry) => ({ ...entry, submittedAt: 1 })));
    expect(value.text).toBe('Read https://relay.test/p/rp_1 please');
    expect(value.pages).toEqual([{ receivedId: 'rp_1', host: 'relay.test', title: 'Plan' }]);
    expect(JSON.stringify(submissions)).not.toContain('private document');
    expect(JSON.stringify(submissions)).not.toContain(page.marker);
  });

  test('keeps raw queued submissions first and raw composer submission last', () => {
    const submissions = buildChatInputHistorySubmissions({
      inputMode: 'normal',
      queuedMessages: [
        { content: '/queued one', attachments: [ATTACHMENT] },
        { content: '/queued two', attachments: [] },
      ],
      composerText: '/composer raw',
      composerAttachments: [ATTACHMENT],
      includeComposer: true,
    });

    expect(submissions?.map((submission) => submission.text)).toEqual([
      '/queued one',
      '/queued two',
      '/composer raw',
    ]);
    expect(submissions?.[0]).toEqual(createInputHistorySubmission('/queued one', [ATTACHMENT]));
    expect(submissions?.[2]).toEqual(createInputHistorySubmission('/composer raw', [ATTACHMENT]));
  });

  test('omits history submissions for shell mode', () => {
    expect(buildChatInputHistorySubmissions({
      inputMode: 'shell',
      queuedMessages: [{ content: 'echo hello', attachments: [ATTACHMENT] }],
      composerText: 'pwd',
      composerAttachments: [ATTACHMENT],
      includeComposer: true,
    })).toBe(undefined);
  });
});

describe('mapInputHistoryEntriesToValues', () => {
  test('recalling a large VS Code file keeps the short disk note on resend', () => {
    const input = useInputStore.getState();
    try {
      input.addVSCodeFileAttachment('/repo/trace.log', 'trace.log', 30 * 1024 * 1024);
      const [file] = input.getAttachedFiles();
      const entry = createInputHistorySubmission('Read [trace.log]', [file]);
      const [recalled] = mapInputHistoryEntriesToValues([{ ...entry, submittedAt: 1 }]);
      expect(file.dataUrl.startsWith('data:text/plain;x-openchamber=path-note;')).toBe(true);
      expect(recalled.attachments[0].dataUrl).toBe(file.dataUrl);
      expect(recalled.attachments[0].vscodePath).toBe('/repo/trace.log');
    } finally {
      input.clearAttachedFiles();
    }
  });

  test('keeps chronological order and materializes supported attachments', () => {
    const entries: InputHistoryEntry[] = [
      {
        text: 'oldest',
        attachmentKeys: ['a'],
        restorableAttachments: [{
          key: 'server-file',
          source: 'file-url',
          filename: 'server.txt',
          mimeType: 'text/plain',
          size: 11,
          reference: '/repo/server.txt',
        }],
        submittedAt: 1,
      },
      {
        text: 'newest',
        attachmentKeys: ['b'],
        restorableAttachments: [{
          key: 'vscode-file',
          source: 'vscode-file',
          filename: 'editor.ts',
          mimeType: 'text/plain',
          size: 22,
          reference: '/repo/editor.ts',
        }],
        submittedAt: 2,
      },
    ];

    const values = mapInputHistoryEntriesToValues(entries);

    expect(values.map((value) => value.text)).toEqual(['oldest', 'newest']);
    expect(values[0]?.attachments[0]?.filename).toBe('server.txt');
    expect(values[0]?.attachments[0]?.dataUrl).toBe('/repo/server.txt');
    expect(values[0]?.attachments[0]?.source).toBe('local');
    expect(values[1]?.attachments[0]?.filename).toBe('editor.ts');
    expect(values[1]?.attachments[0]?.vscodePath).toBe('/repo/editor.ts');
    expect(values[1]?.attachments[0]?.vscodeSource).toBe('file');
    expect(values[1]?.attachments[0]?.source).toBe('vscode');
  });

  test('drops unsupported attachment descriptors', () => {
    const unsupported: InputHistoryAttachment = {
      key: 'bad',
      source: 'file-url',
      filename: 'bad.txt',
      mimeType: 'text/plain',
      size: 1,
      reference: 'data:text/plain;base64,Zm9v',
    };
    const entries: InputHistoryEntry[] = [{
      text: 'value',
      attachmentKeys: ['bad'],
      restorableAttachments: [unsupported],
      submittedAt: 1,
    }];

    expect(mapInputHistoryEntriesToValues(entries)[0]?.attachments).toEqual([]);
  });
});

describe('buildInputHistoryNavigatorIdentity', () => {
  test('includes scope and full identity so bucket changes reset navigation', () => {
    expect(buildInputHistoryNavigatorIdentity('global', {
      runtimeKey: 'runtime-a',
      directory: '/repo',
      sessionId: 'session-1',
    })).toBe('global\nruntime-a\n/repo\nsession-1');

    expect(buildInputHistoryNavigatorIdentity('session', {
      runtimeKey: 'runtime-a',
      directory: '/repo',
      sessionId: 'session-1',
    })).toBe('session\nruntime-a\n/repo\nsession-1');
  });
});

describe('mergeSessionInputHistory', () => {
  const entry = (text: string, submittedAtMs: number): InputHistoryEntry => ({
    text,
    attachmentKeys: [],
    restorableAttachments: [],
    submittedAt: submittedAtMs * 1000,
  });

  test('recalls transcript prompts when nothing is persisted yet', () => {
    const values = mergeSessionInputHistory(
      [{ text: 'first', createdAt: 10 }, { text: 'second', createdAt: 20 }],
      [],
    );

    expect(values.map((value) => value.text)).toEqual(['first', 'second']);
    expect(values[0]?.attachments).toEqual([]);
  });

  test('interleaves persisted entries by time and collapses duplicates onto the persisted entry', () => {
    const persisted: InputHistoryEntry = {
      ...entry('second', 20),
      restorableAttachments: [{
        key: 'server-file',
        source: 'file-url',
        filename: 'server.txt',
        mimeType: 'text/plain',
        size: 11,
        reference: '/repo/server.txt',
      }],
    };
    const values = mergeSessionInputHistory(
      [{ text: 'first', createdAt: 10 }, { text: 'second', createdAt: 20 }, { text: 'fourth', createdAt: 40 }],
      [persisted, entry('reverted', 30)],
    );

    expect(values.map((value) => value.text)).toEqual(['first', 'second', 'reverted', 'fourth']);
    expect(values[1]?.attachments[0]?.filename).toBe('server.txt');
  });
});

describe('buildComposerHistoryValues', () => {
  const entry = (text: string, submittedAtMs: number): InputHistoryEntry => ({
    text,
    attachmentKeys: [],
    restorableAttachments: [],
    submittedAt: submittedAtMs * 1000,
  });

  test('browses only shell commands in shell mode', () => {
    const values = buildComposerHistoryValues({
      inputMode: 'shell',
      scope: 'session',
      prompts: [{ text: 'explain this repo', createdAt: 10 }],
      commands: [{ text: 'git status', createdAt: 20 }, { text: 'bun test', createdAt: 30 }],
      entries: [entry('pwd', 25)],
    });

    expect(values.map((value) => value.text)).toEqual(['git status', 'bun test']);
    expect(values[0]?.attachments).toEqual([]);
  });

  test('browses only prompts in normal mode', () => {
    const values = buildComposerHistoryValues({
      inputMode: 'normal',
      scope: 'session',
      prompts: [{ text: 'explain this repo', createdAt: 10 }],
      commands: [{ text: 'git status', createdAt: 20 }],
      entries: [entry('pwd', 25)],
    });

    expect(values.map((value) => value.text)).toEqual(['explain this repo', 'pwd']);
  });

  test('skips old empty history entries but keeps a restorable file in both scopes', () => {
    const file = { ...entry('', 30), restorableAttachments: [{
      key: 'server-file', source: 'file-url' as const, filename: 'notes.txt',
      mimeType: 'text/plain', size: 12, reference: '/repo/notes.txt',
    }] };
    for (const scope of ['session', 'global'] as const) {
      const values = buildComposerHistoryValues({
        inputMode: 'normal', scope, prompts: [{ text: '   ', createdAt: 10 }], commands: [],
        entries: [entry('first', 10), entry('', 20), file, entry('last', 40)],
      });
      expect(values.map((value) => value.text || value.attachments[0]?.filename)).toEqual(['first', 'notes.txt', 'last']);
    }
  });

  test('keeps the global scope prompt bucket unchanged', () => {
    const values = buildComposerHistoryValues({
      inputMode: 'normal',
      scope: 'global',
      prompts: [{ text: 'explain this repo', createdAt: 10 }],
      commands: [{ text: 'git status', createdAt: 20 }],
      entries: [entry('pwd', 25)],
    });

    expect(values.map((value) => value.text)).toEqual(['pwd']);
  });
});
