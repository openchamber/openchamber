import type { Scene } from '../types.ts';
import { repoSteps } from './steps.ts';
import { INTEGRATE_CLEAN, INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO } from './write-shared.ts';

const { get, post, sh } = repoSteps('{{repo}}');

export const writeIntegrateScenes: Scene[] = [
  {
    id: 'write_integrate_plan',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'HEAD', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'HEAD' }),
      post('/api/git/integrate/plan', {}),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', targetBranch: 'main' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: '-bad' }),
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'no-such', targetBranch: 'main' }),
    ],
  },
  {
    id: 'write_integrate_reads',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      post('/api/git/integrate/conflict-details', { tempWorktreePath: '{{repo}}' }),
      post('/api/git/integrate/cherry-pick-status', { tempWorktreePath: '{{repo}}' }),
      post('/api/git/integrate/conflicts', {}),
      post('/api/git/integrate/conflict-details', {}),
      post('/api/git/integrate/cherry-pick-status', {}),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}/missing' }),
      post('/api/git/integrate/conflict-details', { tempWorktreePath: '{{repo}}/missing' }),
      post('/api/git/integrate/cherry-pick-status', { tempWorktreePath: '{{repo}}/missing' }),
    ],
  },
  {
    id: 'write_integrate_clean',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/plan', { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main' }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main', commits: [INTEGRATE_CLEAN] },
      }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main', commits: [] },
      }),
      post('/api/git/integrate/run', { plan: {} }),
      post('/api/git/integrate/run', {}),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'main', commits: ['xyz'] },
      }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: '-x', targetBranch: 'main', commits: [] },
      }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'missing', commits: [] },
      }),
    ],
  },
  {
    id: 'write_integrate_conflict',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { temp: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      post('/api/git/integrate/conflict-details', { tempWorktreePath: '{{temp}}' }),
      post('/api/git/integrate/cherry-pick-status', { tempWorktreePath: '{{temp}}' }),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      sh('printf "resolved\\n" > "{{temp}}/shared.txt" && git -C "{{temp}}" add shared.txt'),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 2 } }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '4' }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
    ],
  },
  {
    id: 'write_integrate_two',
    repo: 'write_integrate',
    steps: [
      sh('git branch other main && git branch third main'),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { temp: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'other', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { second: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'clean', targetBranch: 'third', commits: [INTEGRATE_CLEAN] },
      }),
      post('/api/git/integrate/abort', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      sh('git worktree remove --force "{{temp}}"; printf "resolved\\n" > "{{second}}/shared.txt" && git -C "{{second}}" add shared.txt'),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{second}}', revision: 1 } }),
      get('/api/git/branches'),
    ],
  },
  {
    id: 'write_integrate_abort',
    repo: 'write_integrate',
    steps: [
      post('/api/git/integrate/run', {
        plan: { repoRoot: '{{repo}}', sourceBranch: 'task', targetBranch: 'main', commits: [INTEGRATE_TASK_ONE, INTEGRATE_TASK_TWO] },
      }, {}, { keep: { temp: 'state.tempWorktreePath' } }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      post('/api/git/integrate/abort', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{temp}}', revision: 1 } }),
      post('/api/git/integrate/conflicts', { directory: '{{repo}}' }),
      get('/api/git/status'),
      get('/api/git/log', { maxCount: '2' }),
      post('/api/git/integrate/abort', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{repo}}', revision: 1 } }),
      post('/api/git/integrate/continue', { state: { repoRoot: '{{repo}}', tempWorktreePath: '{{repo}}', revision: 1 } }),
      post('/api/git/integrate/abort', {}),
      post('/api/git/integrate/continue', {}),
    ],
  },
];
