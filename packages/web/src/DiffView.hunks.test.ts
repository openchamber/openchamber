import { afterAll, expect, test } from 'vitest';
import { closeDiffHunkWorkers, exerciseDiffHunkActions, exerciseDocstringColors, exerciseFindCollapsedContext, exerciseHiddenWhitespace, exerciseMobileComparisonContextExpansion, exerciseTrailingContextExpansion } from '@openchamber/ui/components/views/DiffView.hunks.fixture';

afterAll(closeDiffHunkWorkers);

// The actual view imports Vite asset globs. Run its UI-owned DOM fixture through
// the web renderer's transform pipeline instead of mocking those modules.
test('hunk actions refresh unchanged-status patches, survive full context and exclude historical diffs', () => exerciseDiffHunkActions());
test('full-context and action reads must describe the same file version', () => exerciseDiffHunkActions('cold'));
test('cached action patches cannot be paired with a newer full-context display', () => exerciseDiffHunkActions('cached'));
test('single-hunk inline actions require matching display and action versions too', () => exerciseDiffHunkActions('cold-single'));
test('split-view hunk controls occupy the matching rendered annotation rows', () => exerciseDiffHunkActions(undefined, 'side-by-side'));
test('wrapped split-view hunk controls sit at their hunk', () => exerciseDiffHunkActions(undefined, 'side-by-side', true));
test('patch-only diffs offer the lines after the last hunk and expand them from the full file', () => exerciseTrailingContextExpansion());
test('split view puts the trailing row in the left column', () => exerciseTrailingContextExpansion('side-by-side'));
test('mobile commit diffs expand collapsed context from the full file and survive a failed read', () => exerciseMobileComparisonContextExpansion());
test('hidden whitespace drops re-indented hunks, withholds hunk actions and notes whitespace-only files', () => exerciseHiddenWhitespace());
test('Find expands and centers a collapsed context match in the old file', () => exerciseFindCollapsedContext('deletions'));
test('Find expands and centers a collapsed context match in the new file', () => exerciseFindCollapsedContext('additions'));
test('code after a docstring with a hidden start is colored as code, with one whole-file read per version', async () => {
  expect(await exerciseDocstringColors()).toEqual({ colored: true, coloredAgain: true, shownLines: 6, reads: [3, 5000, 3] });
});
test('a file over the line limit keeps its patch', async () => {
  expect(await exerciseDocstringColors(6000)).toEqual({ colored: false, coloredAgain: false, shownLines: 8, reads: [3, 5000, 3] });
});
test('a click on the lines below counts while the whole file waits for its highlight', async () => {
  expect(await exerciseDocstringColors(2000, true)).toMatchObject({ colored: true, shownLines: 28 });
});
