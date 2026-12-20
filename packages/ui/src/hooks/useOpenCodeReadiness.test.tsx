import { afterEach, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearWorktreeBootstrapState, setWorktreeBootstrapState } from '@/lib/worktrees/worktreeBootstrap';
import { useOpenCodeReadiness } from './useOpenCodeReadiness';

const WORKTREE = '/repo/worktrees/setup-failed';

function Probe() {
  const readiness = useOpenCodeReadiness('models', WORKTREE);
  return <>{readiness.isUnavailable ? 'unavailable' : readiness.isLoading ? 'loading' : 'ready'}</>;
}

afterEach(() => clearWorktreeBootstrapState(WORKTREE));

test('a worktree whose setup failed reads as unavailable, not as still loading', () => {
  expect(renderToStaticMarkup(<Probe />)).toBe('loading');

  setWorktreeBootstrapState(WORKTREE, { status: 'failed', error: 'Worktree checkout hydration failed', updatedAt: 1 });

  expect(renderToStaticMarkup(<Probe />)).toBe('unavailable');
});
