import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import type { WorktreeMetadata } from '@/types/worktree';
import { createSessionOwnershipIndex } from '../sessions/sessionOwnership';
import { deriveTimelineActivityItems } from './activitySections';
import { resolveSidebarSessionLocations } from './sessionLocation';

const projects = [{ id: 'repo', normalizedPath: '/repo', label: 'Repo' }];
const session = (id: string, directory: string): Session => ({
  id, directory, title: id, projectID: 'opencode-repo', cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1, archived: 0 },
});

const worktreeMeta = (path: string, branch: string): WorktreeMetadata => ({
  path,
  projectDirectory: '/repo',
  branch,
  label: branch,
});

const resolveLocations = (
  records: Session[],
  availableWorktreesByProject: Map<string, WorktreeMetadata[]>,
  gitBranches: ReadonlyMap<string, string | null> = new Map(),
  hideBranchMatchingProjectLabel = true,
) => {
  const ownership = createSessionOwnershipIndex(records, projects, availableWorktreesByProject, false);
  return resolveSidebarSessionLocations({
    sessions: records, projects, ownerBySessionId: ownership.bySessionId,
    availableWorktreesByProject, gitBranches, homeDirectory: null,
    hideBranchMatchingProjectLabel,
  });
};

describe('resolveSidebarSessionLocations', () => {
  test('a session in a machine project of its own names the project, the branch the machine reported and the machine, with the machine mark', () => {
    const machineDirectory = '/nodes/f0f00f5875a1/home/exedev/mh-proj';
    const machineProjects = [...projects, { id: 'machine-proj', normalizedPath: machineDirectory, label: 'mh-proj' }];
    const records = [session('machine', machineDirectory)];
    const ownership = createSessionOwnershipIndex(records, machineProjects, new Map(), false);
    const location = resolveSidebarSessionLocations({
      sessions: records, projects: machineProjects, ownerBySessionId: ownership.bySessionId,
      availableWorktreesByProject: new Map(), gitBranches: new Map([[machineDirectory, 'feature/login']]), homeDirectory: null, hideBranchMatchingProjectLabel: true,
      machineNameById: new Map([['f0f00f5875a1', 'island-sideboard']]),
    }).get('machine');
    expect(location).toMatchObject({ projectId: 'machine-proj', projectLabel: 'mh-proj', branchLabel: 'feature/login', machineName: 'island-sideboard', place: 'machine' });
  });

  test('keeps a restored missing-worktree session in Timeline with its actual request directory', () => {
    const restored = session('restored', '/worktrees/deleted');
    const ownership = createSessionOwnershipIndex(
      [restored], projects, new Map(), false, [], [{ id: 'opencode-repo', worktree: '/repo' }],
    );
    for (const hideBranchMatchingProjectLabel of [true, false]) {
      const locations = resolveSidebarSessionLocations({
        sessions: [restored], projects, ownerBySessionId: ownership.bySessionId,
        availableWorktreesByProject: new Map(), gitBranches: new Map(),
        homeDirectory: null, hideBranchMatchingProjectLabel,
      });
      expect(locations.get(restored.id)).toEqual({
        projectId: 'repo', groupDirectory: restored.directory, projectLabel: 'Repo',
        branchLabel: null, machineName: null, place: null, worktree: null,
      });
      const items = deriveTimelineActivityItems({
        sessions: [restored], getSessionLocation: (id) => locations.get(id) ?? null,
        getSessionNode: (record) => ({ session: record, children: [], worktree: null }),
      });
      expect(items[0]?.node.session).toBe(restored);
      expect(items[0]?.projectId).toBe('repo');
      expect(items[0]?.groupDirectory).toBe('/worktrees/deleted');
    }
  });

  test('keeps worktree metadata and the distinct Recent/Timeline branch-label policies', () => {
    const record = session('worktree', '/worktrees/feature');
    const worktree: WorktreeMetadata = {
      path: record.directory, projectDirectory: '/repo', branch: 'Repo', label: 'feature',
    };
    const availableWorktreesByProject = new Map([['/repo', [worktree]]]);
    const ownership = createSessionOwnershipIndex([record], projects, availableWorktreesByProject, false);
    for (const hideBranchMatchingProjectLabel of [true, false]) {
      const locations = resolveSidebarSessionLocations({
        sessions: [record], projects, ownerBySessionId: ownership.bySessionId,
        availableWorktreesByProject, gitBranches: new Map(), homeDirectory: null,
        hideBranchMatchingProjectLabel,
      });
      expect(locations.get(record.id)?.worktree).toBe(worktree);
      expect(locations.get(record.id)?.branchLabel).toBe(hideBranchMatchingProjectLabel ? null : 'Repo');
    }
  });

  test('leaves unrelated sessions unassigned and hides detached HEAD', () => {
    const records = [session('unowned', '/elsewhere'), session('detached', '/repo')];
    const ownership = createSessionOwnershipIndex(records, projects, new Map(), false);
    const locations = resolveSidebarSessionLocations({
      sessions: records, projects, ownerBySessionId: ownership.bySessionId,
      availableWorktreesByProject: new Map(), gitBranches: new Map([['/repo', 'HEAD']]),
      homeDirectory: null, hideBranchMatchingProjectLabel: false,
    });
    expect(locations.has('unowned')).toBe(false);
    expect(locations.get('detached')?.branchLabel).toBeNull();
  });

  test('resolves worktree metadata for sessions inside <worktree>/sub through the longest prefix', () => {
    const exact = session('exact', '/worktrees/feature');
    const sub = session('sub', '/worktrees/feature/sub');
    const deeper = session('deeper', '/worktrees/feature/sub/deeper');
    const worktree = worktreeMeta('/worktrees/feature', 'feature-1');
    const availableWorktreesByProject = new Map([['/repo', [worktree]]]);
    const locations = resolveLocations([exact, sub, deeper], availableWorktreesByProject);

    for (const record of [exact, sub, deeper]) {
      expect(locations.get(record.id)?.projectId).toBe('repo');
      expect(locations.get(record.id)?.worktree).toBe(worktree);
      expect(locations.get(record.id)?.branchLabel).toBe('feature-1');
      expect(locations.get(record.id)?.groupDirectory).toBe(record.directory);
    }
  });

  test('prefers the innermost containing worktree for nested worktrees', () => {
    const nested = session('nested', '/tmp/wt/outer/inner/sub');
    const outer = worktreeMeta('/tmp/wt/outer', 'outer');
    const inner = worktreeMeta('/tmp/wt/outer/inner', 'inner');
    const locations = resolveLocations([nested], new Map([['/repo', [outer, inner]]]));

    expect(locations.get('nested')?.worktree).toBe(inner);
    expect(locations.get('nested')?.branchLabel).toBe('inner');
  });

  test('keeps the project root and unregistered worktree buckets out of the index', () => {
    const rootRecord = session('root-record', '/repo/');
    const featureSub = session('feature-sub', '/worktrees/feature/sub');
    const rootWorktree = worktreeMeta('/repo', 'main');
    const feature = worktreeMeta('/worktrees/feature/', 'feature-1');
    const foreign = worktreeMeta('/elsewhere/wt', 'other');
    const availableWorktreesByProject = new Map([
      ['/repo/', [rootWorktree, feature]],
      ['/elsewhere', [foreign]],
    ]);
    const locations = resolveLocations([rootRecord, featureSub], availableWorktreesByProject);

    // `/repo/` normalizes to the configured project root, so the root entry
    // never becomes a worktree; the normalized worktree key still resolves.
    expect(locations.get('root-record')?.worktree).toBeNull();
    expect(locations.get('feature-sub')?.worktree).toBe(feature);
  });

  test('live git status wins over stored worktree metadata, including <worktree>/sub', () => {
    const exact = session('exact', '/worktrees/feature');
    const sub = session('sub', '/worktrees/feature/sub');
    const worktree = worktreeMeta('/worktrees/feature', 'stored-1');
    const locations = resolveLocations(
      [exact, sub],
      new Map([['/repo', [worktree]]]),
      new Map([['/worktrees/feature', 'live-1'], ['/worktrees/feature/sub', 'live-sub']]),
      false,
    );

    expect(locations.get('exact')?.branchLabel).toBe('live-1');
    expect(locations.get('sub')?.branchLabel).toBe('live-sub');
    // The stored branch stays reachable through the node's worktree for the
    // project-row fallback, never as the displayed Recent/Timeline label.
    expect(locations.get('exact')?.worktree?.branch).toBe('stored-1');
    expect(locations.get('sub')?.worktree?.branch).toBe('stored-1');
  });

  test('falls back to the worktree-root live branch and only then to stored metadata', () => {
    const sub = session('sub', '/worktrees/feature/sub');
    const worktree = worktreeMeta('/worktrees/feature', 'stored-1');
    const availableWorktreesByProject = new Map([['/repo', [worktree]]]);

    const rootLive = resolveLocations(
      [sub], availableWorktreesByProject, new Map([['/worktrees/feature', 'live-1']]), false,
    );
    expect(rootLive.get('sub')?.branchLabel).toBe('live-1');

    const storedOnly = resolveLocations([sub], availableWorktreesByProject, new Map(), false);
    expect(storedOnly.get('sub')?.branchLabel).toBe('stored-1');
  });

  test('a child in a project subfolder takes the branch of its own project root', () => {
    const allProjects = [...projects, { id: 'tools', normalizedPath: '/repo/tools', label: 'Tools' }];
    const child = (id: string, directory: string): Session => ({ ...session(id, directory), parentID: 'lead' });
    const records = [
      session('lead', '/repo'), session('root-sub', '/repo/src'),
      child('own-sub', '/repo/src'), child('tools-sub', '/repo/tools/src'), child('exact', '/repo/tools/live'), child('gone', '/worktrees/deleted'),
    ];
    const ownership = createSessionOwnershipIndex(records, allProjects, new Map(), false, [], [{ id: 'opencode-repo', worktree: '/repo' }]);
    const branchesWith = (gitBranches: ReadonlyMap<string, string | null>, rootBranchByProjectId?: ReadonlyMap<string, string | null>) => {
      const locations = resolveSidebarSessionLocations({
        sessions: records, projects: allProjects, ownerBySessionId: ownership.bySessionId, availableWorktreesByProject: new Map(),
        gitBranches, homeDirectory: null, rootBranchByProjectId, hideBranchMatchingProjectLabel: false,
      });
      return Object.fromEntries(records.map(({ id }) => [id, locations.get(id)?.branchLabel]));
    };

    expect(branchesWith(new Map([['/repo', 'main'], ['/repo/tools', 'tools-work'], ['/repo/tools/live', 'own']]))).toEqual({
      lead: 'main', 'root-sub': null, 'own-sub': 'main', 'tools-sub': 'tools-work', exact: 'own', gone: null,
    });
    expect(branchesWith(new Map([['/repo', 'HEAD']]), new Map([['repo', 'main'], ['tools', 'tools-root']]))).toMatchObject({
      'own-sub': null, 'tools-sub': 'tools-root',
    });
  });

  test('a child below a checkout registered inside a worktree ignores the stored branch of that worktree', () => {
    const allProjects = [...projects, { id: 'tools', normalizedPath: '/wt/feat/tools', label: 'Tools' }];
    const worktrees = new Map([['/repo', [worktreeMeta('/wt/feat', 'feat-stale')]]]);
    const records = [
      session('lead', '/repo'), { ...session('tools-sub', '/wt/feat/tools/src'), parentID: 'lead' }, { ...session('feat-sub', '/wt/feat/src'), parentID: 'lead' },
    ];
    const ownership = createSessionOwnershipIndex(records, allProjects, worktrees, false);
    const locate = (gitBranches: ReadonlyMap<string, string | null>) => resolveSidebarSessionLocations({
      sessions: records, projects: allProjects, ownerBySessionId: ownership.bySessionId, availableWorktreesByProject: worktrees,
      gitBranches, homeDirectory: null, hideBranchMatchingProjectLabel: false,
    });

    const live = locate(new Map([['/wt/feat', 'feat-live'], ['/wt/feat/tools', 'tools-work']]));
    expect(live.get('tools-sub')).toMatchObject({ projectId: 'tools', branchLabel: 'tools-work', worktree: null });
    expect(live.get('feat-sub')).toMatchObject({ projectId: 'repo', branchLabel: 'feat-live' });
    expect(locate(new Map()).get('tools-sub')?.branchLabel).toBeNull();
    expect(locate(new Map([['/wt/feat', 'HEAD']])).get('feat-sub')?.branchLabel).toBeNull();
  });

  test('labels a session of an isolated space with the space name and groups it by the space directory', () => {
    const SPACE = 'a1b2c3d4e5f6';
    const records = [session('in-space', `/spaces/${SPACE}/repo/src`), session('at-root', '/repo')];
    const ownership = createSessionOwnershipIndex(records, projects, new Map(), false, [], [], [
      { id: SPACE, name: 'Fix login', state: 'complete', projectDirectory: '/repo', directory: `/spaces/${SPACE}/repo` },
    ]);
    const locations = resolveSidebarSessionLocations({
      sessions: records, projects, ownerBySessionId: ownership.bySessionId,
      availableWorktreesByProject: new Map(), gitBranches: new Map([[`/spaces/${SPACE}/repo`, 'master']]), homeDirectory: null,
      hideBranchMatchingProjectLabel: false,
      spaceLabelById: new Map([[SPACE, 'Fix login']]),
    });
    expect(locations.get('in-space')).toEqual({
      projectId: 'repo', groupDirectory: `/spaces/${SPACE}/repo`, projectLabel: 'Repo', branchLabel: 'Fix login', machineName: null, place: 'space', worktree: null,
    });
    expect(locations.get('at-root')?.branchLabel).toBeNull();
    expect(locations.get('at-root')?.place).toBeNull();
  });

  test('deriveTimelineActivityItems exposes per-session secondaryMeta so nested children keep their own project and branch', () => {
    const allProjects = [
      { id: 'api', normalizedPath: '/api', label: 'acme-api' },
      { id: 'docs', normalizedPath: '/docs', label: 'acme-docs' },
    ];
    const lead = session('lead', '/api');
    const sameRepoChild = { ...session('child-wt', '/api/.wt/billing'), parentID: lead.id };
    const crossRepoChild = { ...session('child-docs', '/docs/.wt/refresh'), parentID: lead.id };
    const apiWt = { path: '/api/.wt/billing', projectDirectory: '/api', branch: 'feature/billing', label: 'feature/billing' };
    const docsWt = { path: '/docs/.wt/refresh', projectDirectory: '/docs', branch: 'docs/refresh', label: 'docs/refresh' };
    const availableWorktreesByProject = new Map([
      ['/api', [apiWt]],
      ['/docs', [docsWt]],
    ]);
    const ownership = createSessionOwnershipIndex([lead, sameRepoChild, crossRepoChild], allProjects, availableWorktreesByProject, false);
    const locations = resolveSidebarSessionLocations({
      sessions: [lead, sameRepoChild, crossRepoChild],
      projects: allProjects,
      ownerBySessionId: ownership.bySessionId,
      availableWorktreesByProject,
      gitBranches: new Map([['/api', 'main']]),
      homeDirectory: null,
      rootBranchByProjectId: new Map([['api', 'main'], ['docs', 'main']]),
      hideBranchMatchingProjectLabel: false,
    });
    const items = deriveTimelineActivityItems({
      sessions: [lead],
      getSessionLocation: (id) => locations.get(id) ?? null,
      getSessionNode: (record) => ({ session: record, children: [], worktree: locations.get(record.id)?.worktree ?? null }),
    });
    expect(items[0]?.secondaryMeta).toEqual({ projectLabel: 'acme-api', branchLabel: 'main', machineName: null, place: null });
    expect(items[0]?.getSecondaryMeta?.('child-wt')).toEqual({ projectLabel: 'acme-api', branchLabel: 'feature/billing', machineName: null, place: null });
    expect(items[0]?.getSecondaryMeta?.('child-docs')).toEqual({ projectLabel: 'acme-docs', branchLabel: 'docs/refresh', machineName: null, place: null });
  });
});
