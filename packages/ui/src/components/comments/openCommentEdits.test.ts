import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';

import { toast } from '@/components/ui';
import { buildAttachmentCitationText } from '@/components/chat/attachmentCitations';
import { setPanelCommentSaver } from '@/lib/contextWindow/panelCommentEdits';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { fileCommentKey, fileCommentStore, type CommentImages } from '@/lib/unfinishedComments';
import { getInlineCommentDraftKey, useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useInputStore } from '@/sync/input-store';
import { registerCommentEditor, saveCommentEditsForSend } from './openCommentEdits';

const mine = { directory: '/repo', sessionKey: 'ses_mine' };
const other = { directory: '/repo', sessionKey: 'ses_other' };
const attachments = { runtimeKey: getRuntimeKey(), directory: '/repo', sessionId: 'ses_mine' };
const attach = useInputStore.getState().addAttachedFile;
let errors: unknown[] = [];
let toastError: ReturnType<typeof spyOn>;

const comment = (target: typeof mine, path = '/repo/src/a.ts') => {
  const draftId = useInlineCommentDraftStore.getState().addDraft(target, {
    source: 'file', fileLabel: path, startLine: 2, endLine: 2, code: 'x', language: '', text: 'old words',
  });
  if (!draftId) throw new Error('comment was not created');
  return draftId;
};

const edit = (target: typeof mine, draftId: string, text: string, images?: CommentImages, path = '/repo/src/a.ts') => {
  const targetKey = getInlineCommentDraftKey(getRuntimeKey(), target.directory, target.sessionKey);
  if (!targetKey) throw new Error('no target');
  const place = { runtimeKey: getRuntimeKey(), path, kind: 'line' as const };
  const key = fileCommentKey(place);
  fileCommentStore.setState(({ fields }) => ({ fields: { ...fields, [key]: { place, edits: {
    ...fields[key]?.edits, [targetKey]: { selection: { start: 2, end: 2 }, text, images, editing: { draftId, target, sessionId: target.sessionKey, savedText: 'old words' } },
  } } } }));
};

const texts = (target: typeof mine) => useInlineCommentDraftStore.getState().getDrafts(target).map((draft) => draft.text);
const openEdits = () => Object.values(fileCommentStore.getState().fields).flatMap(({ edits }) => Object.values(edits).map(({ text }) => text));
const send = (panelAsked = false) => saveCommentEditsForSend({ target: mine, attachments, t: (key, params) => `${key}:${params?.file ?? ''}`, panelAsked });

beforeEach(() => {
  useInlineCommentDraftStore.setState({ drafts: {} });
  fileCommentStore.setState({ fields: {} });
  useInputStore.getState().setAttachedFiles([], attachments);
  errors = [];
  toastError = spyOn(toast, 'error').mockImplementation((message) => {
    errors.push(message);
    return 'toast';
  });
});

afterEach(() => {
  toastError.mockRestore();
  setPanelCommentSaver(null);
  useInputStore.setState({ addAttachedFile: attach });
});

test('a send saves every open edit of its own chat, hidden files included, and leaves another chat alone', async () => {
  edit(mine, comment(mine), ' new words ');
  edit(mine, comment(mine, '/repo/src/b.ts'), 'other file', undefined, '/repo/src/b.ts');
  edit(other, comment(other), 'not yours');

  expect(await send()).toBe('ready');
  expect(texts(mine)).toEqual(['new words', 'other file']);
  expect(texts(other)).toEqual(['old words']);
  expect(openEdits()).toEqual(['not yours']);
});

test('an untouched open form does not put old text over a comment changed elsewhere', async () => {
  const draftId = comment(mine);
  edit(mine, draftId, 'old words');
  useInlineCommentDraftStore.getState().updateDraft(mine, draftId, { text: 'changed in the composer' });

  expect(await send()).toBe('ready');
  expect(texts(mine)).toEqual(['changed in the composer']);
});

test('an emptied edit holds the send, names the file and changes nothing', async () => {
  edit(mine, comment(mine), 'new words');
  edit(mine, comment(mine, '/repo/src/b.ts'), '  ', undefined, '/repo/src/b.ts');

  expect(await send()).toBe('held');
  expect(errors).toEqual(['inlineComment.toast.emptyEdit:b.ts']);
  expect(texts(mine)).toEqual(['old words', 'old words']);
  expect(openEdits()).toEqual(['new words', '  ']);
});

test('an edit with no room left holds the send and stays open', async () => {
  const huge = 'x'.repeat(1024 * 1024 + 1);
  edit(mine, comment(mine), huge);

  expect(await send()).toBe('held');
  expect(errors).toEqual(['inlineComment.toast.noRoom:']);
  expect(texts(mine)).toEqual(['old words']);
  expect(openEdits()).toEqual([huge]);
});

test('the send waits for the pictures an edit cites, and only for those', async () => {
  const added: string[] = [];
  useInputStore.setState({ addAttachedFile: async (file, target) => {
    await Promise.resolve();
    added.push(file.name);
    const current = useInputStore.getState().getAttachedFiles(target);
    useInputStore.getState().setAttachedFiles([...current, {
      id: file.name, file, filename: file.name, dataUrl: 'data:image/png;base64,', mimeType: 'image/png', size: 1, source: 'local',
    }], target);
    return true;
  } });
  const images = new Map(['image-1.png', 'image-2.png'].map((name) => [name, new File(['x'], name, { type: 'image/png' })]));
  edit(mine, comment(mine), `see ${buildAttachmentCitationText(['image-1.png'])}`, images);

  expect(await send()).toBe('waited');
  expect(added).toEqual(['image-1.png']);
  expect(await send()).toBe('ready');
});

test('a picture that cannot be attached leaves its form open, and the next send attaches only what is missing', async () => {
  const tried: string[] = [];
  const failing = new Set(['image-2.png']);
  useInputStore.setState({ addAttachedFile: async (file) => {
    tried.push(file.name);
    return !failing.has(file.name);
  } });
  const text = `see ${buildAttachmentCitationText(['image-1.png'])} ${buildAttachmentCitationText(['image-2.png'])}`;
  const images = new Map(['image-1.png', 'image-2.png'].map((name) => [name, new File(['x'], name)]));
  edit(mine, comment(mine), text, images);

  expect(await send()).toBe('held');
  expect(errors).toEqual(['chat.chatInput.toast.clipboardAttachFailed:']);
  expect(openEdits()).toEqual([text]);
  expect(texts(mine)).toEqual(['old words']);

  failing.clear();
  expect(await send()).toBe('waited');
  expect(tried).toEqual(['image-1.png', 'image-2.png', 'image-2.png']);
  expect(openEdits()).toEqual([]);
  expect(texts(mine)).toEqual([text]);
});

test('text typed while a picture attaches is saved, and clearing it meanwhile holds the send', async () => {
  const text = `see ${buildAttachmentCitationText(['image-1.png'])}`;
  const sendWhileTyping = async (typed: string) => {
    const draftId = comment(mine);
    const images = () => new Map([['image-1.png', new File(['x'], 'image-1.png')]]);
    useInputStore.setState({ addAttachedFile: async () => {
      edit(mine, draftId, typed, images());
      return true;
    } });
    edit(mine, draftId, text, images());
    return send();
  };
  expect(await sendWhileTyping('typed later')).toBe('waited');
  expect(texts(mine)).toEqual(['typed later']);
  expect(await sendWhileTyping('')).toBe('held');
});

test('an editor that refuses to save holds the send, and another chat\'s editor is not asked', async () => {
  comment(mine);
  const asked: string[] = [];
  const stopOther = registerCommentEditor(other, () => { asked.push('other'); return true; });
  const stopMine = registerCommentEditor(mine, () => { asked.push('mine'); return false; });
  expect(await send()).toBe('held');
  stopMine();
  expect(await send()).toBe('ready');
  stopOther();
  expect(asked).toEqual(['mine']);
});

test('edits saved in the detached panel window reach this window before the send, and its refusal holds it', async () => {
  const draftId = comment(mine);
  setPanelCommentSaver(async () => ({ saved: [{ draftId, text: 'typed in the panel' }], refused: null }));
  expect(await send()).toBe('waited');
  expect(texts(mine)).toEqual(['typed in the panel']);
  expect(await send(true)).toBe('ready');

  setPanelCommentSaver(async () => ({ saved: [], refused: { reason: 'empty', file: '/repo/src/a.ts' } }));
  expect(await send()).toBe('held');
  expect(errors).toEqual(['inlineComment.toast.emptyEdit:a.ts']);
});
