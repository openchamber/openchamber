import type { Canon, Scene } from './types.ts';
import { repoSteps } from './git/steps.ts';
import { readStatusScenes } from './git/read-status-scenes.ts';
import { readDiffScenes } from './git/read-diff-scenes.ts';
import { readHistoryScenes } from './git/read-history-scenes.ts';
import { readRefsScenes } from './git/read-refs-scenes.ts';
import { readExtraScenes } from './git/read-extra-scenes.ts';

const { get } = repoSteps('{{repo}}');

const scenes: Scene[] = [
  ...readStatusScenes,
  ...readDiffScenes,
  ...readHistoryScenes,
  ...readRefsScenes,
  ...readExtraScenes,
];

export const canon: Canon = {
  'GET /api/git/status': { repo: 'dirty' , query: { directory: '{{repo}}' } },
  'POST /api/git/status/batch': { repo: 'dirty', query: { directory: '{{repo}}' }, body: { directories: ['{{repo}}'] } },
  'GET /api/git/check': { repo: 'plain' , query: { directory: '{{repo}}' } },
  'GET /api/git/toplevel': { repo: 'plain' , query: { directory: '{{repo}}' } },
  'GET /api/git/primary-root': { repo: 'plain' , query: { directory: '{{repo}}' } },
  'GET /api/git/diff': { repo: 'dirty', query: { directory: '{{repo}}',  path: 'unstaged.txt' } },
  'POST /api/git/diffs': { repo: 'dirty', query: { directory: '{{repo}}' }, body: { paths: ['unstaged.txt', 'staged.txt'] } },
  'GET /api/git/file-diff': { repo: 'dirty', query: { directory: '{{repo}}',  path: 'unstaged.txt' } },
  'GET /api/git/range-diff': { repo: 'plain', query: { directory: '{{repo}}',  base: 'HEAD~1', head: 'HEAD' } },
  'GET /api/git/range-files': { repo: 'plain', query: { directory: '{{repo}}',  base: 'HEAD~1', head: 'HEAD' } },
  'GET /api/git/range-file-versions': { repo: 'plain', query: { directory: '{{repo}}',  base: 'HEAD~1', head: 'HEAD', path: 'README.md' } },
  'GET /api/git/branch-base': { repo: 'plain', query: { directory: '{{repo}}',  branch: 'feature' } },
  'GET /api/git/blame': { repo: 'plain', query: { directory: '{{repo}}',  path: 'README.md' } },
  'GET /api/git/log': { repo: 'plain', query: { directory: '{{repo}}',  maxCount: '2' } },
  'GET /api/git/commit-files': {
    repo: 'plain',
    before: [get('/api/git/log', { maxCount: '1' }, { keep: { sha: 'latest.hash' } })],
    query: { directory: '{{repo}}',  hash: '{{sha}}' },
  },
  'GET /api/git/commit-diff': {
    repo: 'plain',
    before: [get('/api/git/log', { maxCount: '1' }, { keep: { sha: 'latest.hash' } })],
    query: { directory: '{{repo}}',  hash: '{{sha}}', path: 'README.md' },
  },
  'GET /api/git/commit-file-diff': {
    repo: 'plain',
    before: [get('/api/git/log', { maxCount: '1' }, { keep: { sha: 'latest.hash' } })],
    query: { directory: '{{repo}}',  hash: '{{sha}}', path: 'README.md' },
  },
  'POST /api/git/commit-summaries': {
    repo: 'plain',
    before: [get('/api/git/log', { maxCount: '1' }, { keep: { sha: 'latest.hash' } })],
    query: { directory: '{{repo}}' },
    body: { shas: ['{{sha}}'] },
  },
  'GET /api/git/conflict-details': { repo: 'plain' , query: { directory: '{{repo}}' } },
  'GET /api/git/branches': { repo: 'plain' , query: { directory: '{{repo}}' } },
  'POST /api/git/branch-push-status': { repo: 'plain', query: { directory: '{{repo}}' }, body: { branches: ['main', 'feature'] } },
  'GET /api/git/stashes': { repo: 'stashes' , query: { directory: '{{repo}}' } },
  'POST /api/git/stashes/file-counts': { repo: 'stashes', query: { directory: '{{repo}}' }, body: { refs: ['stash@{0}'] } },
  'GET /api/git/worktree-type': { repo: 'plain' , query: { directory: '{{repo}}' } },
  'GET /api/git/remotes': { repo: 'read_remote' , query: { directory: '{{repo}}' } },
  'GET /api/git/remote-url': { repo: 'read_remote' , query: { directory: '{{repo}}' } },
  'POST /api/git/projects': { repo: 'dirty', query: { directory: '{{repo}}' }, body: { directories: ['{{repo}}'], fields: ['status', 'root'] } },
  'POST /api/git/project-worktrees': { repo: 'worktrees', query: { directory: '{{repo}}' }, body: { directories: ['{{repo}}'] } },
  'POST /api/git/validate-directory': { repo: 'plain', query: { directory: '{{repo}}' }, body: { directory: '{{repo}}', worktreeRoot: '{{root}}' } },
  'POST /api/git/canonicalize-worktree-state': { repo: 'plain', query: { directory: '{{repo}}' }, body: { directory: '{{repo}}' } },
};

export { scenes };
