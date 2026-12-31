import { binding } from '../../native.js';
import { parseDiffHeaderPaths, readGitName } from '../git/patch-paths.js';
import type * as API from '../../../contracts/lib/walkthrough/hunks.js';
export type { DiffFile, DiffHunk } from '../../../contracts/lib/walkthrough/hunks.js';

const parse = binding<(patch: string | undefined, scope: string, header: typeof parseDiffHeaderPaths, name: typeof readGitName) =>
  ReturnType<typeof API.parseDiffFiles>>('walkthrough.parse');
export const parseDiffFiles: typeof API.parseDiffFiles = (patch, scope = 'diff') => parse(patch, scope, parseDiffHeaderPaths, readGitName);
export const indexHunks = binding<typeof API.indexHunks>('walkthrough.index');
export const listHunkIds = binding<typeof API.listHunkIds>('walkthrough.ids');
