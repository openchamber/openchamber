import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';

import {
  createSessionOwnershipIndex,
  orderSessionOwnership,
  type SessionOwnershipRecord,
} from './sessionOwnership';

const ownershipSession = (
  id: string,
  options: {
    directory?: string;
    projectID?: string;
    project?: { id?: string; worktree?: string };
  } = {},
): SessionOwnershipRecord => ({
  id,
  projectID: options.projectID ?? options.project?.id ?? 'project',
  directory: options.directory ?? '/workspace',
  title: id,
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  project: options.project,
});

describe('createSessionOwnershipIndex', () => {
  test('assigns machine worktrees to their matched checkout and leaves unmatched machine sessions without a project', () => {
    const island = 'a1b2c3d4e5f6';
    const other = '0f0f0f0f0f0f';
    const sessions = [
      ownershipSession('on-island', { directory: `/nodes/${island}/home/me/app`, projectID: 'island-app' }),
      ownershipSession('island-worktree', { directory: `/nodes/${island}/home/me/.wt/app-fix`, projectID: 'island-app' }),
      ownershipSession('other-worktree', { directory: `/nodes/${other}/home/me/.wt/app-fix`, projectID: 'island-app' }),
      ownershipSession('unmatched-root', { directory: `/nodes/${island}/srv/tool`, projectID: 'island-tool' }),
      ownershipSession('unmatched-worktree', { directory: `/nodes/${island}/srv/.wt/tool-x`, projectID: 'island-tool' }),
    ];
    // Only registered hub projects get sidebar rows; an unmatched remote checkout is not a project.
    const projects = [{ id: 'app', normalizedPath: '/Users/me/app' }];
    const nodeWorks = [
      { nodeId: island, directory: `/nodes/${island}/home/me/app`, projectDirectory: '/Users/me/app' },
      { nodeId: island, directory: `/nodes/${island}/srv/tool`, projectDirectory: `/nodes/${island}/srv/tool` },
    ];

    const sameRepositoryOnThisComputer = [{ id: 'island-app', worktree: '/Users/me/app' }];
    const ownership = createSessionOwnershipIndex(sessions, projects, new Map(), false, [], sameRepositoryOnThisComputer, [], undefined, nodeWorks);

    expect(ownership.bySessionId.get('on-island')).toEqual({ projectId: 'app', projectRoot: '/Users/me/app', scopeDirectory: `/nodes/${island}/home/me/app`, kind: 'node', nodeId: island });
    expect(ownership.bySessionId.get('island-worktree')).toEqual({
      projectId: 'app', projectRoot: '/Users/me/app', scopeDirectory: `/nodes/${island}/home/me/.wt/app-fix`,
      kind: 'node', nodeId: island, checkoutDirectory: `/nodes/${island}/home/me/app`,
    });
    expect(ownership.bySessionId.has('other-worktree')).toBe(false);
    expect(ownership.bySessionId.has('unmatched-root')).toBe(false);
    expect(ownership.bySessionId.has('unmatched-worktree')).toBe(false);
    expect(createSessionOwnershipIndex(sessions, projects, new Map(), true, [], [], [], undefined, nodeWorks).bySessionId.has('island-worktree')).toBe(false);
  });

  test("keeps a session in a sub-folder of a machine checkout in the checkout, and gives a worktree inside the checkout its own scope", () => {
    const island = 'a1b2c3d4e5f6';
    const checkout = `/nodes/${island}/srv/app`;
    const sessions = [
      ownershipSession('sub-folder', { directory: `${checkout}/packages/ui`, projectID: 'island-app' }),
      ownershipSession('nested-worktree', { directory: `${checkout}/.wt/fix/src`, projectID: 'island-app' }),
    ];
    const nodeWorks = [{ nodeId: island, directory: checkout, projectDirectory: '/Users/me/app', worktrees: [`${checkout}/.wt/fix`] }];
    const ownership = createSessionOwnershipIndex(sessions, [{ id: 'app', normalizedPath: '/Users/me/app' }], new Map(), false, [], [], [], undefined, nodeWorks);

    expect(ownership.bySessionId.get('sub-folder')).toEqual({ projectId: 'app', projectRoot: '/Users/me/app', scopeDirectory: checkout, kind: 'node', nodeId: island });
    expect(ownership.bySessionId.get('nested-worktree')).toEqual({
      projectId: 'app', projectRoot: '/Users/me/app', scopeDirectory: `${checkout}/.wt/fix`, kind: 'node', nodeId: island, checkoutDirectory: checkout,
    });
  });

  test("a worktree kept inside a machine's own project takes its sessions from the project", () => {
    const island = 'a1b2c3d4e5f6';
    const checkout = `/nodes/${island}/srv/app`;
    const worktree = `${checkout}/.wt/fix`;
    const ownership = createSessionOwnershipIndex(
      [
        ownershipSession('root', { directory: checkout }),
        ownershipSession('nested', { directory: `${worktree}/src` }),
      ],
      [{ id: 'machine-app', normalizedPath: checkout }],
      new Map(), false, [], [], [], undefined,
      [{ nodeId: island, directory: checkout, projectDirectory: checkout, worktrees: [worktree] }],
    );

    expect(ownership.bySessionId.get('root')?.scopeDirectory).toBe(checkout);
    expect(ownership.bySessionId.get('nested')).toMatchObject({ projectId: 'machine-app', scopeDirectory: worktree });
  });

  test('assigns sessions to the deepest project and registered worktree', () => {
    const sessions = [
      { id: 'nested', directory: '/projects/app/packages/admin/src' },
      { id: 'external-worktree', directory: '/worktrees/app-feature/src' },
      { id: 'worktree-fallback', project: { worktree: '/worktrees/app-feature/src' } },
      { id: 'directory-wins', directory: '/projects/app/packages/admin', project: { worktree: '/projects/app' } },
      { id: 'windows', directory: 'c:\\Projects\\App\\src' },
      { id: 'unassigned', directory: '/elsewhere' },
    ] as unknown as Session[];
    const projects = [
      { id: 'app', normalizedPath: '/projects/app' },
      { id: 'admin', normalizedPath: '/projects/app/packages/admin' },
      { id: 'windows-app', normalizedPath: 'C:/Projects/App' },
    ];
    const worktrees = new Map([
      ['/projects/app', [{ path: '/worktrees/app-feature' }]],
    ]);

    const ownership = createSessionOwnershipIndex(sessions, projects, worktrees, false);

    expect(ownership.bySessionId.get('nested')?.projectId).toBe('admin');
    expect(ownership.bySessionId.get('external-worktree')).toEqual({
      projectId: 'app',
      projectRoot: '/projects/app',
      scopeDirectory: '/worktrees/app-feature',
      kind: 'worktree',
    });
    expect(ownership.bySessionId.get('worktree-fallback')?.scopeDirectory).toBe('/worktrees/app-feature');
    expect(ownership.bySessionId.get('directory-wins')?.projectId).toBe('admin');
    expect(ownership.bySessionId.get('windows')?.projectId).toBe('windows-app');
    expect(ownership.bySessionId.has('unassigned')).toBe(false);
    expect(ownership.sessionsByProject.get('admin')?.map((session) => session.id)).toEqual([
      'nested',
      'directory-wins',
    ]);
    expect(ownership.sessionsByScope.get('/worktrees/app-feature')).toEqual(new Set([
      'external-worktree',
      'worktree-fallback',
    ]));
  });

  test('uses verified active associated directory after configured owners and before project ID fallback', () => {
    const owners = new Map([['nested', {
      directory: '/linked/repository', projectId: 'app', projectRoot: '/projects/app',
    }]]);
    const sessions = [
      ownershipSession('nested', { projectID: 'global', directory: '/linked/repository' }),
      ownershipSession('wrong-directory', { projectID: 'global', directory: '/linked/other' }),
      ownershipSession('configured', { directory: '/worktrees/app-feature/src' }),
    ];
    const ownership = createSessionOwnershipIndex(
      sessions,
      [{ id: 'app', normalizedPath: '/projects/app' }],
      new Map([['/projects/app', [{ path: '/worktrees/app-feature' }]]]),
      false,
      [],
      [],
      [],
      owners,
    );

    expect(ownership.bySessionId.get('nested')).toEqual({
      projectId: 'app', projectRoot: '/projects/app', scopeDirectory: '/projects/app', kind: 'project',
    });
    expect(ownership.bySessionId.has('wrong-directory')).toBe(false);
    expect(ownership.bySessionId.get('configured')?.kind).toBe('worktree');
    expect(createSessionOwnershipIndex(sessions, [{ id: 'app', normalizedPath: '/projects/app' }], new Map(), true, [], [], [], owners)
      .bySessionId.has('nested')).toBe(false);
  });

  test('gives an exact project precedence over a colliding worktree', () => {
    const ownership = createSessionOwnershipIndex(
      [{ id: 'nested', directory: '/projects/app/packages/admin/src' } as Session],
      [
        { id: 'app', normalizedPath: '/projects/app' },
        { id: 'admin', normalizedPath: '/projects/app/packages/admin' },
      ],
      new Map([['/projects/app', [{ path: '/projects/app/packages/admin' }]]]),
      false,
    );

    expect(ownership.bySessionId.get('nested')?.projectId).toBe('admin');
    expect(ownership.bySessionId.get('nested')?.kind).toBe('project');
  });

  test('indexes archived sessions separately', () => {
    const ownership = createSessionOwnershipIndex(
      [],
      [{ id: 'app', normalizedPath: '/projects/app' }],
      new Map([['/projects/app', [{ path: '/worktrees/app-feature' }]]]),
      false,
      [
        { id: 'archived-child', directory: '/worktrees/app-feature/src', time: { archived: 1 } },
        { id: 'archived-fallback', project: { worktree: '/worktrees/app-feature' }, time: { archived: 1 } },
      ] as unknown as Session[],
    );

    expect(ownership.archivedSessionsByProject.get('app')?.map((session) => session.id)).toEqual([
      'archived-child',
      'archived-fallback',
    ]);
  });

  test('requires exact workspace directories in VS Code', () => {
    const ownership = createSessionOwnershipIndex(
      [
        { id: 'workspace', directory: '/projects/app' },
        { id: 'nested', directory: '/projects/app/packages/ui' },
      ] as Session[],
      [{ id: 'app', normalizedPath: '/projects/app' }],
      new Map(),
      true,
    );

    expect(ownership.bySessionId.get('workspace')?.projectId).toBe('app');
    expect(ownership.bySessionId.has('nested')).toBe(false);
  });

  test('resolves a deleted directory through canonical OpenCode project metadata', () => {
    const ownership = createSessionOwnershipIndex(
      [
        ownershipSession('restored', { projectID: 'opencode-app', directory: '/deleted/worktrees/feature' }),
        ownershipSession('canonical', { projectID: 'opencode-app', project: { id: 'opencode-app', worktree: '/projects/app' } }),
      ],
      [{ id: 'configured-app', normalizedPath: '/projects/app' }],
      new Map([['/projects/app', [{ path: '/worktrees/feature' }]]]),
      false,
    );

    expect(ownership.bySessionId.get('restored')).toEqual({
      projectId: 'configured-app',
      projectRoot: '/projects/app',
      scopeDirectory: '/projects/app',
      kind: 'project',
    });
  });

  test('does not file a session bound to the global project id under a sibling project', () => {
    const ownership = createSessionOwnershipIndex(
      [ownershipSession('leaked', { projectID: 'global', directory: '/parent/plain-b' })],
      [{ id: 'repo-a', normalizedPath: '/parent/repo-a' }],
      new Map(),
      false,
      [],
      [{ id: 'global', worktree: '/parent/repo-a' }],
    );

    expect(ownership.bySessionId.has('leaked')).toBe(false);
  });

  test('resolves a managed worktree through its git project ID before a registered home ancestor', () => {
    const projects = [
      { id: 'home', normalizedPath: '/Users/me' },
      { id: 'my-project', normalizedPath: '/Users/me/Developer/my-project' },
    ];
    const authoritative = [{ id: 'opencode-my-project', worktree: '/Users/me/Developer/my-project' }];
    const sessions = [
      ownershipSession('worktree-lead', {
        projectID: 'opencode-my-project',
        directory: '/Users/me/.local/share/opencode/worktree/hash/feat-example/src',
      }),
    ];

    // Before worktree topology arrives, the session still belongs to the git project, not Home.
    expect(createSessionOwnershipIndex(sessions, projects, new Map(), false, [], authoritative).bySessionId.get('worktree-lead')).toEqual({
      projectId: 'my-project',
      projectRoot: '/Users/me/Developer/my-project',
      scopeDirectory: '/Users/me/Developer/my-project',
      kind: 'project',
    });
    expect(createSessionOwnershipIndex(sessions, projects, new Map(), true, [], authoritative).bySessionId.has('worktree-lead')).toBe(false);
  });

  test('keeps a deeper registered project over its repository git project ID', () => {
    const ownership = createSessionOwnershipIndex(
      [ownershipSession('nested', { projectID: 'opencode-app', directory: '/projects/app/packages/admin/src' })],
      [
        { id: 'app', normalizedPath: '/projects/app' },
        { id: 'admin', normalizedPath: '/projects/app/packages/admin' },
      ],
      new Map(),
      false,
      [],
      [{ id: 'opencode-app', worktree: '/projects/app' }],
    );

    expect(ownership.bySessionId.get('nested')).toMatchObject({ projectId: 'admin', kind: 'project' });
  });

  test('resolves a bare session projectID from authoritative global project metadata', () => {
    const ownership = createSessionOwnershipIndex(
      [ownershipSession('restored', { projectID: 'opencode-app', directory: '/deleted/worktrees/feature' })],
      [{ id: 'configured-app', normalizedPath: '/projects/app' }],
      new Map(),
      false,
      [],
      [{ id: 'opencode-app', worktree: '/projects/app' }],
    );

    expect(ownership.bySessionId.get('restored')?.projectId).toBe('configured-app');
  });

  test('indexes an archived child from a deleted managed worktree when search passes it as a session', () => {
    const child = { ...ownershipSession('archived-child', {
      projectID: 'opencode-app', directory: '/deleted/worktrees/feature',
    }), parentID: 'parent', time: { created: 1, updated: 1, archived: 1 } };

    const ownership = createSessionOwnershipIndex(
      [child],
      [{ id: 'configured-app', normalizedPath: '/projects/app' }],
      new Map(),
      false,
      [],
      [{ id: 'opencode-app', worktree: '/projects/app' }],
    );

    expect(ownership.bySessionId.get('archived-child')?.projectId).toBe('configured-app');
  });

  test('prefers authoritative project metadata over conflicting embedded metadata', () => {
    const ownership = createSessionOwnershipIndex(
      [ownershipSession('restored', {
        projectID: 'opencode-app',
        directory: '/deleted/worktrees/feature',
        project: { id: 'opencode-app', worktree: '/projects/embedded' },
      })],
      [
        { id: 'configured-authoritative', normalizedPath: '/projects/authoritative' },
        { id: 'configured-embedded', normalizedPath: '/projects/embedded' },
      ],
      new Map(),
      false,
      [],
      [{ id: 'opencode-app', worktree: '/projects/authoritative' }],
    );

    expect(ownership.bySessionId.get('restored')?.projectId).toBe('configured-authoritative');
  });

  test('leaves conflicting embedded canonical roots unassigned', () => {
    const ownership = createSessionOwnershipIndex(
      [
        ownershipSession('restored', { projectID: 'opencode-app', directory: '/deleted/worktree' }),
        ownershipSession('metadata-one', { project: { id: 'opencode-app', worktree: '/projects/one' } }),
        ownershipSession('metadata-two', { project: { id: 'opencode-app', worktree: '/projects/two' } }),
      ],
      [
        { id: 'configured-one', normalizedPath: '/projects/one' },
        { id: 'configured-two', normalizedPath: '/projects/two' },
      ],
      new Map(),
      false,
    );

    expect(ownership.bySessionId.has('restored')).toBe(false);
  });

  test('keeps deleted-directory sessions unassigned without a canonical configured root', () => {
    const ownership = createSessionOwnershipIndex(
      [ownershipSession('restored', {
        projectID: 'opencode-app',
        directory: '/deleted/worktrees/feature',
        project: { id: 'opencode-app', worktree: '/deleted/worktrees/feature' },
      })],
      [{ id: 'configured-app', normalizedPath: '/projects/app' }],
      new Map(),
      false,
    );

    expect(ownership.bySessionId.has('restored')).toBe(false);
  });

  test('prefers exact topology over OpenCode project metadata fallback', () => {
    const ownership = createSessionOwnershipIndex(
      [
        ownershipSession('worktree', { projectID: 'opencode-app', directory: '/worktrees/app-feature' }),
        ownershipSession('canonical', { project: { id: 'opencode-app', worktree: '/projects/app' } }),
      ],
      [{ id: 'configured-app', normalizedPath: '/projects/app' }],
      new Map([['/projects/app', [{ path: '/worktrees/app-feature' }]]]),
      false,
    );

    expect(ownership.bySessionId.get('worktree')?.scopeDirectory).toBe('/worktrees/app-feature');
    expect(ownership.bySessionId.get('worktree')?.kind).toBe('worktree');
  });

  test('supports a Windows drive root project', () => {
    const ownership = createSessionOwnershipIndex(
      [{ id: 'windows-root', directory: 'c:\\Users\\name\\project' } as Session],
      [{ id: 'drive', normalizedPath: 'C:/' }],
      new Map(),
      false,
    );

    expect(ownership.bySessionId.get('windows-root')?.projectId).toBe('drive');
    expect(ownership.bySessionId.get('windows-root')?.scopeDirectory).toBe('C:/');
  });

  test('resolves report-sized data once instead of once per project consumer', () => {
    const projects = Array.from({ length: 15 }, (_, index) => ({
      id: `project-${index}`,
      normalizedPath: `/projects/${index}`,
    }));
    const worktrees = new Map(projects.map((project, projectIndex) => [
      project.normalizedPath,
      Array.from({ length: projectIndex < 7 ? 5 : 4 }, (_, index) => ({
        path: `/worktrees/${projectIndex}/${index}`,
      })),
    ]));
    const sessions = Array.from({ length: 14_561 }, (_, index) => ({
      id: `session-${index}`,
      directory: `/worktrees/${index % 15}/${index % 4}/session/${index}`,
    })) as unknown as Session[];

    const ownership = createSessionOwnershipIndex(sessions, projects, worktrees, false);

    expect(ownership.bySessionId.size).toBe(14_561);
    expect(ownership.directoryResolutions).toBeLessThan(14_561 * 2);
    expect([...ownership.sessionsByProject.values()].reduce((total, bucket) => total + bucket.length, 0)).toBe(14_561);
  });

  test('assigns a space\'s sessions to the project the host resolved for it, and drops those of a space without one', () => {
    const SPACE = 'a1b2c3d4e5f6';
    const ORPHAN = '0f0f0f0f0f0f';
    const sessions = [
      { id: 'in-space', directory: `/spaces/${SPACE}/app/src` },
      { id: 'orphan-space', directory: `/spaces/${ORPHAN}/app` },
    ] as unknown as Session[];
    const projects = [{ id: 'app', normalizedPath: '/projects/app' }];
    const spaces = [
      { id: SPACE, name: 'Fix login', state: 'complete' as const, projectDirectory: '/projects/app', directory: `/spaces/${SPACE}/app` },
      { id: ORPHAN, name: 'Old', state: 'stale' as const, projectDirectory: null, directory: null },
    ];

    const ownership = createSessionOwnershipIndex(sessions, projects, new Map(), false, [], [], spaces);

    expect(ownership.bySessionId.get('in-space')).toEqual({
      projectId: 'app',
      projectRoot: '/projects/app',
      scopeDirectory: `/spaces/${SPACE}/app`,
      kind: 'space',
      spaceId: SPACE,
    });
    expect(ownership.bySessionId.has('orphan-space')).toBe(false);
    // VS Code never has spaces.
    expect(createSessionOwnershipIndex(sessions, projects, new Map(), true, [], [], spaces).bySessionId.has('in-space')).toBe(false);
  });

  test('lists only top-level sessions as archived', () => {
    const archivedParent = ownershipSession('archived-parent');
    const archivedChild: SessionOwnershipRecord = { ...ownershipSession('archived-child'), parentID: 'archived-parent' };
    const ownership = createSessionOwnershipIndex(
      [],
      [{ id: 'workspace', normalizedPath: '/workspace' }],
      new Map(),
      false,
      [archivedParent, archivedChild],
    );

    expect(ownership.archivedSessionsByProject.get('workspace')?.map((session) => session.id)).toEqual(['archived-parent']);
  });
});

describe('orderSessionOwnership', () => {
  test('gives each project its sessions in the new order and keeps the array of a project whose order held', () => {
    const a1 = ownershipSession('a1', { directory: '/a' });
    const a2 = ownershipSession('a2', { directory: '/a' });
    const b1 = ownershipSession('b1', { directory: '/b' });
    const b2 = ownershipSession('b2', { directory: '/b' });
    const stray = ownershipSession('stray', { directory: '/elsewhere', projectID: 'none' });
    const owners = createSessionOwnershipIndex([a1, a2, b1, b2, stray], [{ id: 'a', normalizedPath: '/a' }, { id: 'b', normalizedPath: '/b' }], new Map(), false);
    const first = orderSessionOwnership(owners, [a1, b1, a2, stray, b2], null);
    const second = orderSessionOwnership(owners, [b2, a1, b1, a2, stray], first);
    expect(second.sessionsByProject.get('b')).toEqual([b2, b1]);
    expect(second.sessionsByProject.get('a')).toBe(first.sessionsByProject.get('a')!);
    expect(second.bySessionId).toBe(owners.bySessionId);
    expect(second.bySessionId.has('stray')).toBe(false);
    expect(orderSessionOwnership(owners, [a1], second).sessionsByProject.get('a')).toEqual([a1]);
  });
});
