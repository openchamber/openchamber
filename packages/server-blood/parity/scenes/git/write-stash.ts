import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';
import { STASH, STASH_TWO_FIRST, STASH_TWO_SECOND, STASH_CONFLICT, MISSING_HASH } from './write-shared.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const writeStashScenes: Scene[] = [
  {
    id: 'write_stash_push',
    repo: 'write_changes',
    steps: [
      post('/api/git/stash', { message: 'work in progress' }),
      get('/api/git/status'),
      get('/api/git/stashes'),
      post('/api/git/stash', { message: 'again' }),
      get('/api/git/stashes'),
      sh('printf "one\\n" > unstaged.txt && printf "two\\n" > staged.txt && git add staged.txt'),
      post('/api/git/stash', { message: 'paths', paths: ['unstaged.txt'] }),
      get('/api/git/status'),
      post('/api/git/stash', { message: 'bad path', paths: ['missing.txt'] }),
      { method: 'POST', path: '/api/git/stash', body: { message: 'no dir' } },
    ],
  },
  {
    id: 'write_stash_apply',
    repo: 'write_stash',
    steps: [
      post('/api/git/stash/apply', { ref: STASH }),
      get('/api/git/status'),
      get('/api/git/stashes'),
      sh('git checkout -- a.txt'),
      post('/api/git/stash/apply', {}),
      get('/api/git/status'),
      get('/api/git/stashes'),
      post('/api/git/stash/apply', { ref: 'bad' }),
      post('/api/git/stash/apply', { ref: MISSING_HASH }),
      { method: 'POST', path: '/api/git/stash/apply', body: {} },
    ],
  },
  {
    id: 'write_stash_pop_drop',
    repo: 'write_stash',
    steps: [
      post('/api/git/stash/pop', { ref: MISSING_HASH }),
      post('/api/git/stash/drop', { ref: 'bad' }),
      post('/api/git/stash/drop', { ref: MISSING_HASH }),
      post('/api/git/stash/pop', { ref: STASH }),
      get('/api/git/status'),
      get('/api/git/stashes'),
      post('/api/git/stash/pop', { ref: STASH }),
    ],
  },
  {
    id: 'write_stash_drop_item',
    repo: 'write_stash',
    steps: [
      post('/api/git/stash/drop', { ref: STASH }),
      get('/api/git/stashes'),
      post('/api/git/stash/drop', { ref: STASH }),
      { method: 'POST', path: '/api/git/stash/drop', body: { ref: STASH } },
    ],
  },
  {
    id: 'write_stash_two',
    repo: 'write_two_stashes',
    steps: [
      get('/api/git/stashes'),
      post('/api/git/stash/drop', { ref: STASH_TWO_FIRST }),
      post('/api/git/stash/pop', { ref: STASH_TWO_SECOND }),
      post('/api/git/stash/drop', { ref: 'stash@{0}' }),
      post('/api/git/stash/apply', { ref: 'stash@{1}' }),
      get('/api/git/status'),
      get('/api/git/stashes'),
    ],
  },
  {
    id: 'write_stash_conflict',
    repo: 'write_stash_conflict',
    steps: [
      post('/api/git/stash/pop', { ref: STASH_CONFLICT }),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      get('/api/git/stashes'),
      sh('printf "resolved\\n" > a.txt && git add a.txt'),
      get('/api/git/status'),
      post('/api/git/stash/drop', { ref: STASH_CONFLICT }),
      get('/api/git/stashes'),
    ],
  },
  {
    id: 'write_stash_apply_conflict',
    repo: 'write_stash_conflict',
    steps: [
      post('/api/git/stash/apply', {}),
      get('/api/git/status'),
      get('/api/git/conflict-details'),
      get('/api/git/stashes'),
    ],
  },
];
