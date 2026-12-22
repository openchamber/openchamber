import { describe, expect, test } from 'bun:test';
import type { Part } from '@/lib/opencode/model';
import { CONTEXT_METADATA_KEY, type ContextPartPayload } from '@/lib/messages/contextParts';
import { unknownProviderDescriptor } from '@/lib/source-control/providers/descriptor';
import { gitlabLikeDescriptor } from '@/lib/source-control/providers/descriptor.fixture';
import { normalizeUserDisplayParts } from './normalizeUserDisplayParts';
import { savedFileNoteText } from '@/sync/attachment-files';

// SAFETY: a synthetic context part as the composer builds it; normalization
// reads only its identity, type, text and metadata.
const contextPart = (payload: ContextPartPayload): Part => ({
  id: 'prt_1',
  sessionID: 'ses_1',
  messageID: 'msg_1',
  type: 'text',
  text: 'context',
  synthetic: true,
  metadata: { [CONTEXT_METADATA_KEY]: payload },
} as Part);

const filenameOf = (parts: Part[]): string | undefined => {
  const [part] = parts;
  return part?.type === 'file' ? part.filename : undefined;
};

const generic = (id: string | null | undefined) => unknownProviderDescriptor(id ?? '');

describe('normalizeUserDisplayParts', () => {
  test('sent video tiles use the original byte count for inline media and saved path notes', () => {
    const file = { id: 'prt_1', sessionID: 'ses_1', messageID: 'msg_1', type: 'file' as const, filename: 'clip.mp4' };
    const note = savedFileNoteText(file.filename, '/tmp/clip.mp4', 'Saved.', { sizeBytes: 35_119_281 });
    const path = { ...file, mime: 'text/plain', url: `data:text/plain;base64,${btoa(note)}` };
    const inline = { ...file, mime: 'video/mp4', url: `data:video/mp4;base64,${btoa('video')}` };
    const disk = { ...file, mime: 'text/plain', url: 'file:///tmp/clip.mp4' };
    expect(normalizeUserDisplayParts([path], generic)).toEqual([{ ...path, size: 35_119_281 }]);
    expect(normalizeUserDisplayParts([inline], generic)).toEqual([{ ...inline, size: 5 }]);
    expect(normalizeUserDisplayParts([disk, path], generic)).toEqual([{ ...disk, size: 35_119_281 }]);
  });

  test('disk videos with the same filename get their own byte counts', () => {
    const disk = { id: 'a', sessionID: 's', messageID: 'm', type: 'file' as const, filename: 'clip.mp4', mime: 'text/plain', url: 'file:///a/clip.mp4' };
    const other = { ...disk, id: 'b', url: 'file:///b/clip.mp4' };
    const note = (id: string, sizeBytes: number) => ({
      ...disk, id: `${id}-copy`, url: `data:text/plain;base64,${btoa(savedFileNoteText(disk.filename, `/${id}/clip.mp4`, 'Saved.', { sizeBytes }))}`,
    });
    expect(normalizeUserDisplayParts([disk, other, note('b', 200000), note('a', 100000)], generic)).toEqual([
      { ...disk, size: 100000 }, { ...other, size: 200000 },
    ]);
  });

  test('labels a change-request chip by the provider the lookup holds', () => {
    const gitlab = gitlabLikeDescriptor();
    const parts = [contextPart({ kind: 'change-request', provider: gitlab.id, number: 12, title: 'Fix login', url: 'https://gitlab.com/g/r/-/merge_requests/12' })];
    // The generic wording stands until the provider list arrives; the chip is
    // drawn again with the lookup that holds it.
    expect(filenameOf(normalizeUserDisplayParts(parts, generic))).toBe('PR #12: Fix login');
    expect(filenameOf(normalizeUserDisplayParts(parts, (id) => (id === gitlab.id ? gitlab : unknownProviderDescriptor(id ?? ''))))).toBe('!12: Fix login');
  });

  test('a note to a saved copy is hidden when the message carries that file, and kept when it stands alone', () => {
    const file = (id: string, mime: string, filename: string, url: string): Part => ({ id, sessionID: 'ses_1', messageID: 'msg_1', type: 'file', mime, filename, url });
    const note = (detail: string) => `data:text/plain;base64,${btoa(savedFileNoteText('beeps.wav', '/tmp/opencode/openchamber/a/beeps.wav', detail))}`;
    const audio = file('prt_audio', 'audio/wav', 'beeps.wav', `data:audio/wav;base64,${btoa('RIFF')}`);
    const copy = file('prt_copy', 'text/plain', 'beeps.wav', note('The same file is attached to this message.'));
    const pathOnly = file('prt_path', 'text/plain', 'beeps.wav', note('The model cannot read this attachment directly.'));
    const otherText = file('prt_text', 'text/plain', 'beeps.wav', `data:text/plain;base64,${btoa('plain text')}`);

    expect(normalizeUserDisplayParts([audio, copy], generic)).toEqual([audio]);
    expect(normalizeUserDisplayParts([pathOnly], generic)).toEqual([pathOnly]);
    expect(normalizeUserDisplayParts([audio, otherText], generic)).toEqual([audio, otherText]);
    expect(normalizeUserDisplayParts([otherText, copy], generic)).toEqual([otherText]);
  });

  test('a note is hidden next to a file mentioned by path, which the composer sends as text/plain until OpenCode reads it', () => {
    const mentioned: Part = { id: 'prt_mention', sessionID: 'ses_1', messageID: 'msg_1', type: 'file', mime: 'text/plain', filename: '/tmp/clips/beeps.wav', url: 'file:///tmp/clips/beeps.wav' };
    const copy: Part = { id: 'prt_copy', sessionID: 'ses_1', messageID: 'msg_1', type: 'file', mime: 'text/plain', filename: '/tmp/clips/beeps.wav', url: `data:text/plain;x-openchamber=path-note;base64,${btoa(savedFileNoteText('beeps.wav', '/tmp/clips/beeps.wav', 'The same file is attached to this message.'))}` };

    expect(normalizeUserDisplayParts([mentioned, copy], generic)).toEqual([mentioned]);
  });
});
