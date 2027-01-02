import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const readDiffScenes: Scene[] = [
  {
    id: 'read_diff_unstaged',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'unstaged.txt' })],
  },
  {
    id: 'read_diff_staged',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'staged.txt', staged: 'true' })],
  },
  {
    id: 'read_diff_renamed',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'renamed-now.txt', previousPath: 'renamed.txt', staged: 'true' })],
  },
  {
    id: 'read_diff_spaces_cyrillic',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'name with spaces.txt' }), get('/api/git/diff', { path: 'кирилиця.txt' })],
  },
  {
    id: 'read_diff_binary',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'binary.bin' }), get('/api/git/diff', { path: 'binary.bin', staged: 'true' })],
  },
  {
    id: 'read_diff_context',
    repo: 'plain',
    steps: [sh('i=0 && while [ $i -lt 10 ]; do printf "line %s\\n" "$i" >> big.txt; i=$((i+1)); done && git add big.txt && git commit -q -m lines && sed -i "s/line 5/changed 5/" big.txt'),
      get('/api/git/diff', { path: 'big.txt', context: '0' }), get('/api/git/diff', { path: 'big.txt', context: '1' })],
  },
  {
    id: 'read_diff_special',
    repo: 'read_special',
    steps: [get('/api/git/diff', { path: 'newlink.txt' }), get('/api/git/diff', { path: 'lfs.bin' }),
      get('/api/git/diff', { path: 'big.txt' }), get('/api/git/diff', { path: 'pic.png' })],
  },
  {
    id: 'read_diff_submodule',
    repo: 'read_submodule',
    steps: [get('/api/git/diff', { path: 'sub' }), get('/api/git/diff', { path: 'sub', staged: 'true' })],
  },
  {
    id: 'read_diff_missing',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'does-not-exist.txt' })],
  },
  {
    id: 'read_diff_directory',
    repo: 'dirty',
    steps: [get('/api/git/diff', { path: 'not-there' }), sh('mkdir -p untracked-dir && printf x > untracked-dir/x.txt'),
      get('/api/git/diff', { path: 'untracked-dir' })],
  },
  {
    id: 'read_diff_nested',
    repo: 'dirty',
    steps: [sh('mkdir -p nested && git -C nested init -q'), get('/api/git/diff', { path: 'nested' })],
  },
  {
    id: 'read_diff_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/diff', { path: 'note.txt' })],
  },
  {
    id: 'read_diffs_batch',
    repo: 'dirty',
    steps: [post('/api/git/diffs', { paths: ['unstaged.txt', 'staged.txt', 'binary.bin', 'does-not-exist.txt', 'name with spaces.txt'], context: 1 })],
  },
  {
    id: 'read_diffs_staged',
    repo: 'dirty',
    steps: [post('/api/git/diffs', { paths: ['staged.txt', 'renamed-now.txt'], staged: true, context: 0 })],
  },
  {
    id: 'read_diffs_nonrepo',
    repo: 'folder',
    open: false,
    steps: [post('/api/git/diffs', { paths: ['note.txt'] })],
  },
  {
    id: 'read_file_diff_unstaged',
    repo: 'dirty',
    steps: [get('/api/git/file-diff', { path: 'unstaged.txt' })],
  },
  {
    id: 'read_file_diff_staged',
    repo: 'dirty',
    steps: [get('/api/git/file-diff', { path: 'staged.txt', staged: 'true' })],
  },
  {
    id: 'read_file_diff_renamed',
    repo: 'dirty',
    steps: [get('/api/git/file-diff', { path: 'renamed-now.txt', previousPath: 'renamed.txt', staged: 'true' })],
  },
  {
    id: 'read_file_diff_binary',
    repo: 'dirty',
    steps: [get('/api/git/file-diff', { path: 'binary.bin' })],
  },
  {
    id: 'read_file_diff_untracked',
    repo: 'dirty',
    steps: [get('/api/git/file-diff', { path: 'name with spaces.txt' }), get('/api/git/file-diff', { path: 'кирилиця.txt' })],
  },
  {
    id: 'read_file_diff_special',
    repo: 'read_special',
    steps: [get('/api/git/file-diff', { path: 'newlink.txt' }), get('/api/git/file-diff', { path: 'link.txt' }),
      get('/api/git/file-diff', { path: 'pic.png' }), get('/api/git/file-diff', { path: 'pic.png', staged: 'true' }),
      get('/api/git/file-diff', { path: 'lfs.bin' })],
  },
  {
    id: 'read_file_diff_submodule',
    repo: 'read_submodule',
    steps: [get('/api/git/file-diff', { path: 'sub' }), get('/api/git/file-diff', { path: 'sub', staged: 'true' })],
  },
  {
    id: 'read_file_diff_missing',
    repo: 'dirty',
    steps: [get('/api/git/file-diff', { path: 'nope.txt' })],
  },
  {
    id: 'read_file_diff_nonrepo',
    repo: 'folder',
    open: false,
    steps: [get('/api/git/file-diff', { path: 'note.txt' })],
  },
  {
    id: 'read_range_diff',
    repo: 'plain',
    steps: [get('/api/git/range-diff', { base: 'HEAD~1', head: 'HEAD' }),
      get('/api/git/range-diff', { base: 'HEAD~2', head: 'HEAD', path: 'a.txt', context: '1' })],
  },
  {
    id: 'read_range_diff_worktree',
    repo: 'dirty',
    steps: [get('/api/git/range-diff', { base: 'main', head: 'main', includeWorkingTree: 'true' }),
      get('/api/git/range-diff', { base: 'main', head: 'main', path: 'unstaged.txt', includeWorkingTree: 'true' })],
  },
  {
    id: 'read_range_diff_missing_ref',
    repo: 'plain',
    steps: [get('/api/git/range-diff', { base: 'no-such-ref', head: 'HEAD' })],
  },
  {
    id: 'read_range_files',
    repo: 'plain',
    steps: [get('/api/git/range-files', { base: 'HEAD~1', head: 'HEAD' }),
      get('/api/git/range-files', { base: 'HEAD~2', head: 'HEAD' })],
  },
  {
    id: 'read_range_files_worktree',
    repo: 'dirty',
    steps: [get('/api/git/range-files', { base: 'main', head: 'main', includeWorkingTree: 'true' })],
  },
  {
    id: 'read_range_files_missing_ref',
    repo: 'plain',
    steps: [get('/api/git/range-files', { base: 'HEAD', head: 'no-such-ref' })],
  },
  {
    id: 'read_range_versions',
    repo: 'plain',
    steps: [get('/api/git/range-file-versions', { base: 'HEAD~1', head: 'HEAD', path: 'README.md' }),
      get('/api/git/range-file-versions', { base: 'HEAD~2', head: 'HEAD', path: 'a.txt' })],
  },
  {
    id: 'read_range_versions_worktree',
    repo: 'dirty',
    steps: [get('/api/git/range-file-versions', { base: 'main', head: 'main', path: 'unstaged.txt', includeWorkingTree: 'true' })],
  },
  {
    id: 'read_range_versions_special',
    repo: 'read_special',
    steps: [get('/api/git/range-file-versions', { base: 'HEAD', head: 'HEAD', path: 'link.txt', includeWorkingTree: 'true' }),
      get('/api/git/range-file-versions', { base: 'HEAD', head: 'HEAD', path: 'pic.png' })],
  },
];
