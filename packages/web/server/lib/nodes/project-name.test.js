import { describe, expect, it, vi } from 'vitest';

import { HUB_PROJECTS_WAIT_MS, machineProjectName } from './project-name.js';

describe('machineProjectName', () => {
  const projects = [
    { directory: '/home/me/notes', name: 'notes', identity: 'example.com/acme/notes', worktrees: [{ directory: '/home/me/.worktrees/notes-fix', branch: 'fix' }] },
    { directory: '/home/me/notes/tools', name: 'Tools', identity: null, worktrees: [] },
    { directory: 'C:/Users/me/tool', name: 'Scratch Tool', identity: null, worktrees: [] },
  ];
  const hubProjects = async () => [{ name: 'Notes', identity: 'example.com/acme/notes' }];

  it('files a machine directory under the project the sidebar shows', async () => {
    expect(await machineProjectName(projects, hubProjects, '/home/me/notes/src')).toBe('Notes');
    expect(await machineProjectName(projects, hubProjects, '/home/me/.worktrees/notes-fix')).toBe('Notes');
    expect(await machineProjectName(projects, async () => [], '/home/me/notes')).toBe('notes');
    expect(await machineProjectName(projects, hubProjects, '/home/me/notes/tools/')).toBe('Tools');
    expect(await machineProjectName(projects, hubProjects, 'C:\\Users\\me\\tool')).toBe('Scratch Tool');
    expect(await machineProjectName(projects, hubProjects, '/srv/elsewhere/')).toBe('elsewhere');
    expect(await machineProjectName(projects, hubProjects, '/nodes/0123456789ab/home/me/notes/src')).toBe('Notes');
  });

  it('takes the hub project at the same path in the repository, as the sidebar does', async () => {
    const repository = 'example.com/acme/notes';
    const machine = [
      { directory: '/home/me/notes', name: 'notes', identity: repository, prefix: '', worktrees: [] },
      { directory: '/home/me/notes/docs', name: 'docs', identity: repository, prefix: 'docs/', worktrees: [] },
      { directory: '/home/me/old-notes', name: 'old-notes', identity: repository, worktrees: [] },
    ];
    const hub = async () => [
      { name: 'Notes docs', identity: repository, prefix: 'docs/' },
      { name: 'Notes', identity: repository, prefix: '' },
    ];

    expect(await machineProjectName(machine, hub, '/home/me/notes/src')).toBe('Notes');
    expect(await machineProjectName(machine, hub, '/home/me/notes/docs/guide')).toBe('Notes docs');
    expect(await machineProjectName(machine, hub, '/home/me/old-notes')).toBe('Notes docs');
    expect(await machineProjectName(machine.slice(1), async () => [{ name: 'Notes', identity: repository, prefix: '' }], '/home/me/notes/docs')).toBe('Notes');
  });

  it('matches a Windows drive letter in either case, as the sidebar does', async () => {
    const windows = [{ directory: 'C:/Users/me/tool', name: 'Scratch Tool', identity: null, worktrees: [{ directory: 'd:/wt/tool-fix' }] }];

    expect(await machineProjectName(windows, hubProjects, 'c:\\Users\\me\\tool\\src')).toBe('Scratch Tool');
    expect(await machineProjectName(windows, hubProjects, 'D:\\wt\\tool-fix')).toBe('Scratch Tool');
    expect(await machineProjectName(windows, hubProjects, '/nodes/0123456789ab/c:/Users/me/tool')).toBe('Scratch Tool');
  });

  it('takes the deepest worktree that holds the directory, as the sidebar does', async () => {
    const nested = [
      { directory: '/srv/app', name: 'App', identity: null, worktrees: [{ directory: '/staging/release' }] },
      { directory: '/srv/tools', name: 'Tools', identity: null, worktrees: [{ directory: '/staging/release/vendor/tools' }] },
      { directory: '/srv/app-copy', name: 'App copy', identity: null, worktrees: [{ directory: '/staging/release' }] },
    ];

    expect(await machineProjectName(nested, hubProjects, '/staging/release/vendor/tools/src')).toBe('Tools');
    expect(await machineProjectName(nested, hubProjects, '/staging/release/docs')).toBe('docs');
  });

  it('names the machine checkout itself when the hub projects take too long to read, and reads them only for a repository', async () => {
    vi.useFakeTimers();
    try {
      const stalled = vi.fn(() => new Promise(() => {}));
      let name = null;
      void machineProjectName(projects, stalled, '/home/me/notes').then((value) => { name = value; });
      await vi.advanceTimersByTimeAsync(HUB_PROJECTS_WAIT_MS);

      expect(name).toBe('notes');
      expect(await machineProjectName(projects, stalled, 'C:\\Users\\me\\tool')).toBe('Scratch Tool');
      expect(stalled).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
