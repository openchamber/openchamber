import { act } from 'react';
import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import type { ProjectRepository } from '@/lib/projectRepositories';
import type { UnfinishedComment } from '@/lib/unfinishedComments';
import type { SelectedLineRange } from '@pierre/diffs';
import type { FileEntry } from './types';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
    window: browser, document: browser.document, navigator: browser.navigator, Node: browser.Node, Element: browser.Element,
    HTMLElement: browser.HTMLElement, Event: browser.Event, CustomEvent: browser.CustomEvent, localStorage: browser.localStorage,
    sessionStorage: browser.sessionStorage, customElements: browser.customElements, MutationObserver: browser.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true,
});
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ home: '/test' }));
const { createRoot } = await import('react-dom/client');
const { useGitStore } = await import('@/stores/useGitStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { changeCommentFields, fileCommentKey } = await import('@/lib/unfinishedComments');
const { createTextDiffDataFromPatch, keepCommentedDiff } = await import('./diffData');
const { stillChanged } = await import('./changedFiles');
const { useRepositoryChangeGroups } = await import('../git/useRepositoryChangeGroups');
const { diffCommentStore, getKeptDiffs, leavesCommentOut, useKeepCommentedDiff, useKeptComments, WORKING_SCOPE } = await import('./keptDiffs');

const DIRECTORY = '/kept/repo';
const FILE: FileEntry = { path: 'src/a.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 1, isNew: false };
const patchOf = (line: number, text: string) => [
    'diff --git a/src/a.ts b/src/a.ts', '--- a/src/a.ts', '+++ b/src/a.ts', `@@ -${line} +${line} @@`, '-old', `+${text}`, '',
].join('\n');
const DIFF = createTextDiffDataFromPatch(FILE.path, patchOf(3, 'commented'), 'patch');
const EMPTY = createTextDiffDataFromPatch(FILE.path, '', 'patch');
const ignore = () => {};
const translate = (key: string) => key;
const NOTHING_REVERTING = { paths: new Set<string>(), everything: false };
const revertingOf = () => NOTHING_REVERTING;

const setBranch = (current: string) => {
    useGitStore.getState().setActiveDirectory(DIRECTORY);
    useGitStore.setState((state) => {
        const base = state.directories.get(DIRECTORY);
        if (!base) return state;
        const status = { current, files: [], isClean: true, ahead: 0, behind: 0, tracking: null } satisfies GitStatus;
        return { directories: new Map(state.directories).set(DIRECTORY, { ...base, status }) };
    });
};

const repositoryOn = (branch: string, files: FileEntry[]): ProjectRepository => ({
    directory: DIRECTORY, label: 'repo', isRoot: true, isActive: true, read: { kind: 'read' }, branch, ahead: 0, behind: 0,
    files, diffStats: { staged: {}, working: {} },
});

const container = document.createElement('div');
document.body.append(container);
let root = createRoot(container);
let renders = 0;
let groups: ReturnType<typeof useRepositoryChangeGroups> = [];
let commentKey = '';

const Shown = () => {
    renders += 1;
    const comments = useKeptComments(DIRECTORY, FILE.path, WORKING_SCOPE);
    commentKey = comments ? fileCommentKey(comments.line.place) : '';
    useKeepCommentedDiff(comments?.place ?? null, { ...FILE }, DIFF);
    return null;
};
const Listed = ({ repositories }: { repositories: ProjectRepository[] }) => {
    groups = useRepositoryChangeGroups({ repositories, named: false, revertingOf, t: translate, onMove: ignore, onRevertFile: ignore, onViewDiff: ignore });
    return null;
};
const show = (branch: string, files: FileEntry[]) => {
    const repositories = [repositoryOn(branch, files)];
    return act(async () => root.render(<>{files.length > 0 ? <Shown /> : null}<Listed repositories={repositories} /></>));
};
const commentOf = (text: string): UnfinishedComment<SelectedLineRange> => (
    { selection: { start: 3, end: 3, side: 'additions' }, text, anchor: { code: 'commented' } }
);
const write = (text: string) => act(async () => changeCommentFields(diffCommentStore, commentKey, (fields) => (
    { ...fields, fresh: text ? commentOf(text) : undefined }
)));
const listed = () => groups.flatMap((group) => group.entries.map((entry) => entry.path));

const commitWhileCommenting = async () => {
    await act(async () => {
        useSessionUIStore.setState({ currentSessionId: 'ses_one' });
        setBranch('main');
    });
    await show('main', [FILE]);
    await write('half a thought');
    await show('main', []);
};

afterEach(async () => {
    await act(async () => root.unmount());
    diffCommentStore.setState({ fields: {} });
    root = createRoot(container);
});
afterAll(async () => {
    await act(async () => root.unmount());
    fetchSpy.mockRestore();
    browser.close();
});

test('a committed file stays listed with its diff until its comment is closed, without counting as a change', async () => {
    await commitWhileCommenting();
    expect(listed()).toEqual([FILE.path]);
    expect(groups[0]?.entries[0]?.keptDiff).toBe(DIFF);
    expect(stillChanged(groups[0]?.entries ?? [])).toEqual([]);

    await write('');
    expect(listed()).toEqual([]);
    expect(getKeptDiffs()).toEqual([]);
});

test('a file without a comment leaves the list with the commit', async () => {
    await show('main', [FILE]);
    await show('main', []);
    expect(listed()).toEqual([]);
});

test('another branch or session does not list the file, and coming back does', async () => {
    await commitWhileCommenting();
    await act(async () => setBranch('other'));
    await show('other', []);
    expect(listed()).toEqual([]);

    await act(async () => setBranch('main'));
    await show('main', []);
    expect(listed()).toEqual([FILE.path]);

    await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_two' }));
    expect(listed()).toEqual([]);
    await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_one' }));
    expect(listed()).toEqual([FILE.path]);
});

const editIn = (sessionId: string) => act(async () => changeCommentFields(diffCommentStore, commentKey, (fields) => ({
    ...fields,
    edits: {
        ...fields.edits,
        [sessionId]: { ...commentOf('reworded'), editing: { draftId: 'draft', target: { directory: DIRECTORY, sessionKey: sessionId }, sessionId, savedText: 'attached' } },
    },
})));
const openSession = (currentSessionId: string) => act(async () => useSessionUIStore.setState({ currentSessionId }));

test('a file committed from another session stays only where its comment is being edited', async () => {
    await openSession('ses_one');
    await act(async () => setBranch('main'));
    await show('main', [FILE]);
    await editIn('ses_one');
    await openSession('ses_two');
    await show('main', []);
    expect(listed()).toEqual([]);

    await openSession('ses_one');
    expect(listed()).toEqual([FILE.path]);
});

test('closing one session\'s edit leaves the file to the session that still edits', async () => {
    await openSession('ses_one');
    await act(async () => setBranch('main'));
    await show('main', [FILE]);
    await editIn('ses_one');
    await openSession('ses_two');
    await editIn('ses_two');
    await show('main', []);
    await act(async () => changeCommentFields(diffCommentStore, commentKey, ({ edits: { ses_two: _closed, ...edits } }) => ({ edits })));
    expect(listed()).toEqual([]);
    await openSession('ses_one');
    expect(listed()).toEqual([FILE.path]);
});

test('a file committed on another branch stays on the branch its comment was written on', async () => {
    await openSession('ses_one');
    await act(async () => setBranch('main'));
    await show('main', [FILE]);
    await write('half a thought');
    await act(async () => setBranch('other'));
    await show('other', [FILE]);
    await show('other', []);
    await act(async () => setBranch('main'));
    await show('main', []);
    expect(listed()).toEqual([FILE.path]);
});

test('a file that changes again is listed once, as the change it now is', async () => {
    await commitWhileCommenting();
    await show('main', [FILE]);
    expect(listed()).toEqual([FILE.path]);
    expect(groups[0]?.entries[0]?.keptDiff).toBeUndefined();
});

test('recording the diff settles when the caller builds its file entry on every render', async () => {
    await show('main', [FILE]);
    renders = 0;
    await write('half a thought');
    expect(getKeptDiffs()).toHaveLength(1);
    expect(renders).toBeLessThan(5);
});

test('an empty diff replaces the shown one only when no comment is open', () => {
    expect(keepCommentedDiff(DIFF, EMPTY, true)).toBe(DIFF);
    expect(keepCommentedDiff(DIFF, EMPTY, false)).toBe(EMPTY);
    const changed = createTextDiffDataFromPatch(FILE.path, patchOf(3, 'newer'), 'patch');
    expect(keepCommentedDiff(DIFF, changed, true)).toBe(changed);
});

test('a patch asks for the whole file when it no longer shows the commented line', async () => {
    await show('main', [FILE]);
    await write('half a thought');
    const place = { directory: DIRECTORY, path: FILE.path, scope: WORKING_SCOPE };
    const at = (line: number, text: string) => leavesCommentOut(place, createTextDiffDataFromPatch(FILE.path, patchOf(line, text), 'patch'));
    expect(at(3, 'commented')).toBe(false);
    expect(at(40, 'commented')).toBe(false);
    expect(at(40, 'elsewhere')).toBe(true);
    expect(leavesCommentOut(place, EMPTY)).toBe(false);
});
