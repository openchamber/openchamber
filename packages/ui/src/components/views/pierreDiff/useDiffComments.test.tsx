import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act, type RefObject } from 'react';
import type { Root } from 'react-dom/client';
import { FileDiff, type SelectedLineRange } from '@pierre/diffs';
import { OpenCode } from '@opencode/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { I18nProvider } from '@/lib/i18n';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncProvider } from '@/sync/sync-context';
import type { DiffAnnotation } from './types';
import { useDiffComments } from './useDiffComments';

const directory = '/repo';
const text = Array.from({ length: 12 }, (_, index) => `line ${index + 1}`).join('\n');
const sdk = OpenCode.make({ baseUrl: 'http://comments.test', fetch: () => new Promise<Response>(() => undefined) });
const at = (line: number): SelectedLineRange => ({ start: line, end: line, side: 'additions' });

let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let comments: ReturnType<typeof useDiffComments>;
let painted: Array<SelectedLineRange | null>;
let isMobile: boolean;
let instance: RefObject<FileDiff<DiffAnnotation> | null>;

const Harness = () => {
  comments = useDiffComments({
    original: '', modified: text, incomingFileDiff: undefined, fileName: 'a.ts', language: 'ts',
    commentOrigin: undefined, enableComments: true, isMobile, diffInstanceRef: instance,
  });
  return null;
};
const render = () => act(async () => root.render(
  <I18nProvider><SyncProvider sdk={sdk} directory={directory}><Harness /></SyncProvider></I18nProvider>,
));
const openChat = (id: string) => act(async () => useSessionUIStore.setState({ currentSessionId: id }));

beforeEach(async () => {
  dom = installHookTestDom();
  Object.defineProperty(window, '__OPENCHAMBER_SURFACE__', { configurable: true, value: 'desktop' });
  const { createRoot } = await import('react-dom/client');
  root = createRoot(dom.container);
  painted = [];
  isMobile = false;
  const diff = new FileDiff<DiffAnnotation>();
  diff.setSelectedLines = (range) => { painted.push(range); };
  instance = { current: diff };
  useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
  useSessionUIStore.setState({ currentSessionId: 'ses_1', currentSessionDirectory: directory });
  useInputStore.setState({ composerAddress: null });
  useInlineCommentDraftStore.setState({ drafts: {} });
  useInlineCommentDraftStore.getState().addDraft({ directory, sessionKey: 'ses_1' }, {
    source: 'diff', fileLabel: 'a.ts', startLine: 5, endLine: 5, side: 'modified', code: 'line 5', language: 'ts', text: 'saved',
  });
  await render();
});

afterEach(async () => {
  await act(async () => root.unmount());
  Reflect.deleteProperty(window, '__OPENCHAMBER_SURFACE__');
  useInlineCommentDraftStore.setState({ drafts: {} });
  dom.restore();
});

test('the highlight follows the shown field when an edit ends or the chat changes', async () => {
  await act(async () => {
    comments.applySelection(at(9));
    comments.setCommentText('new comment');
  });
  await act(async () => {
    comments.startEdit(comments.fileDrafts[0]);
    comments.applySelection(at(5));
  });
  expect(painted.at(-1)).toEqual(at(5));

  await openChat('ses_2');
  expect(comments.commentText).toBe('new comment');
  expect(painted.at(-1)).toEqual(at(9));

  await openChat('ses_1');
  expect(painted.at(-1)).toEqual(at(5));

  await act(async () => comments.handleCancelComment());
  expect(comments.selection).toEqual(at(9));
  expect(painted.at(-1)).toEqual(at(9));
});

test('a range the diff reports itself is not painted again', async () => {
  await act(async () => comments.handleSelectionChange(at(3)));
  await act(async () => comments.handleSelectionChange({ ...at(3), end: 4 }));
  isMobile = true;
  await render();
  await act(async () => comments.handleSelectionChange(at(6)));
  expect(comments.selection).toMatchObject({ start: 3, end: 6 });
  expect(painted).toEqual([]);
});
