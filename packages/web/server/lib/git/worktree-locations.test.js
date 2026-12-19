import { expect, it } from 'vitest';
import { worktreeLocations } from './worktree-locations.js';

it('releases each Windows location holding a worktree without touching its sibling', () => {
  const running = ['E:\\Repo\\Fix', 'e:\\repo\\fix', 'E:\\REPO\\fix\\ai', 'E:\\Repo\\Fix2'];
  expect(worktreeLocations('E:/Repo/Fix', running, 'win32')).toEqual(running.slice(0, 3));
});

it('keeps case-distinct folders on Unix', () => {
  expect(worktreeLocations('/repo/Fix', ['/repo/fix', '/repo/fix/ai'], 'linux')).toEqual(['/repo/Fix']);
});
