import { describe, expect, test } from 'bun:test';

import { groupDevServersByFolder, mergeDevServerCandidates, placeDevServerCandidates } from './devServers';

const discovered = [
  { port: 3000, url: 'http://localhost:3000/', command: 'node' },
  { port: 4321, url: 'http://localhost:4321/', command: 'node' },
  { port: 4323, url: 'http://localhost:4323/', command: 'node' },
];

describe('dev server candidates', () => {
  test('takes the announced address, which carries the base path', () => {
    const merged = mergeDevServerCandidates({
      announced: ['http://localhost:4323/__analytics'],
      discovered,
    });
    expect(merged.find((entry) => entry.port === 4323)?.url).toBe('http://localhost:4323/__analytics');
  });

  test('takes the address a running project action opened for its port', () => {
    const merged = mergeDevServerCandidates({
      announced: [],
      actionUrls: ['http://dev-host:4321/'],
      discovered,
    });
    expect(merged.find((entry) => entry.port === 4321)?.url).toBe('http://dev-host:4321/');
    expect(merged.find((entry) => entry.port === 4321)?.announced).toBe(false);
    expect(merged.find((entry) => entry.port === 3000)?.url).toBe('http://localhost:3000/');
  });

  test('keeps a listening server whose announcement was mangled', () => {
    // A terminal wrapping ".../localhost:3000" mid-port yields port 300, which
    // parses fine and points nowhere.
    const merged = mergeDevServerCandidates({
      announced: ['http://localhost:300'],
      discovered,
    });
    expect(merged.map((entry) => entry.port)).toContain(3000);
    expect(merged.map((entry) => entry.port)).not.toContain(300);
  });

  test('drops an announced address with nothing listening behind it', () => {
    const merged = mergeDevServerCandidates({
      announced: ['http://localhost:9999/app'],
      discovered,
    });
    expect(merged.map((entry) => entry.port)).not.toContain(9999);
  });

  test('carries what each port serves', () => {
    const merged = mergeDevServerCandidates({
      announced: [],
      discovered: [{ ...discovered[0]!, page: { title: 'Shop', icon: null } }, { ...discovered[1]!, page: null }],
    });
    expect(merged.map((entry) => entry.page)).toEqual([{ title: 'Shop', icon: null }, null]);
  });

  test('lists servers that never announced themselves', () => {
    const merged = mergeDevServerCandidates({ announced: [], discovered });
    expect(merged.map((entry) => entry.port)).toEqual([3000, 4321, 4323]);
    expect(merged.every((entry) => entry.announced === false)).toBe(true);
  });

  test('puts the servers this run announced first', () => {
    const merged = mergeDevServerCandidates({
      announced: ['http://localhost:4323/__analytics'],
      discovered,
    });
    expect(merged[0]?.port).toBe(4323);
  });

  test('falls back to announcements when discovery is unavailable', () => {
    const merged = mergeDevServerCandidates({
      announced: ['http://localhost:4323/__analytics', 'http://localhost:3000'],
      discovered: null,
    });
    expect(merged.map((entry) => entry.port)).toEqual([3000, 4323]);
  });

  test('is empty when neither source has anything', () => {
    expect(mergeDevServerCandidates({ announced: [], discovered: null })).toEqual([]);
    expect(mergeDevServerCandidates({ announced: [], discovered: [] })).toEqual([]);
  });

  test('keeps the folder a server runs in', () => {
    const merged = mergeDevServerCandidates({
      announced: [],
      discovered: [{ port: 3000, url: 'http://localhost:3000/', command: 'node', directory: '/work/site' }],
    });
    expect(merged[0]?.directory).toBe('/work/site');
  });

  test('keeps the process name for discovered and announced servers', () => {
    const candidates = mergeDevServerCandidates({
      announced: ['http://localhost:4323/app'],
      discovered: [
        { port: 3000, url: 'http://localhost:3000/', command: 'bun' },
        { port: 4323, url: 'http://localhost:4323/', command: 'node' },
        { port: 5000, url: 'http://localhost:5000/', command: '' },
      ],
    });
    const placed = placeDevServerCandidates({ candidates, folders: [], directory: '/work' });
    expect(placed.find((entry) => entry.port === 4323)?.command).toBe('node');
    expect(placed.find((entry) => entry.port === 3000)?.command).toBe('bun');
    expect(placed.find((entry) => entry.port === 5000)?.command).toBe('');
    expect(mergeDevServerCandidates({ announced: ['http://localhost:4323'], discovered: null })[0]?.command).toBeUndefined();
  });
});

describe('placing dev servers', () => {
  const folders = [
    { path: '/work/app', projectPath: '/work/app' },
    { path: '/wt/app/feature', projectPath: '/work/app' },
    { path: '/work/site', projectPath: '/work/site' },
  ];
  const server = (port: number, directory?: string, announced = false) => ({
    port,
    url: `http://localhost:${port}/`,
    announced,
    directory,
  });
  const place = (candidates: ReturnType<typeof server>[], directory = '/wt/app/feature') => (
    placeDevServerCandidates({ candidates, folders, directory })
  );

  test('names the project or worktree folder, even from a subfolder', () => {
    const [placed] = place([server(5173, '/wt/app/feature/packages/web')]);
    expect(placed?.folderName).toBe('feature');
    expect(placed?.folderIsWorktree).toBe(true);
    expect(placed?.outsideWork).toBe(false);
  });

  test('names a folder the way the sidebar does, by its label', () => {
    const placed = placeDevServerCandidates({
      candidates: [server(3000, '/work/app'), server(4000, '/wt/app/feature')],
      folders: [
        { path: '/work/app', projectPath: '/work/app', label: 'OpenChamber' },
        { path: '/wt/app/feature', projectPath: '/work/app', label: 'Faster startup' },
      ],
      directory: '/work/app',
    });
    expect(placed.map((entry) => [entry.folderName, entry.folderIsWorktree])).toEqual([
      ['OpenChamber', false], ['Faster startup', true],
    ]);
  });

  test('marks servers started outside every project', () => {
    const placed = place([server(5000, '/'), server(55569, '/Users/me')]);
    expect(placed.map((entry) => entry.outsideWork)).toEqual([true, true]);
    expect(placed.map((entry) => entry.folderName)).toEqual([null, null]);
  });

  test('keeps a server whose folder is unknown, as on Windows', () => {
    const [placed] = place([server(3000)]);
    expect(placed?.outsideWork).toBe(false);
  });

  test('keeps a server that announced itself wherever it runs', () => {
    const [placed] = place([server(8080, '/tmp/elsewhere', true)]);
    expect(placed?.outsideWork).toBe(false);
  });

  test('does not take a sibling folder with a shared prefix for a project', () => {
    const [placed] = place([server(3000, '/work/application')]);
    expect(placed?.outsideWork).toBe(true);
  });

  test('orders the panel folder first, then its project, then the rest by port', () => {
    const placed = place([
      server(3000, '/work/site'),
      server(4000),
      server(5000, '/work/app'),
      server(6000, '/wt/app/feature'),
      server(7000, '/elsewhere', true),
    ]);
    expect(placed.map((entry) => entry.port)).toEqual([7000, 6000, 5000, 3000, 4000]);
  });

  test('sets aside a port that answered without a web page, unless it announced itself', () => {
    const placed = placeDevServerCandidates({
      candidates: [
        { ...server(3000), page: { title: 'Shop', icon: null } },
        { ...server(4000), page: null },
        { ...server(5000, undefined, true), page: null },
        // Not heard back yet, or a server too old to probe: kept, as before probing existed.
        server(6000),
      ],
      folders,
      directory: '/wt/app/feature',
    });
    expect(placed.map((entry) => [entry.port, entry.notWebPage])).toEqual([
      [5000, false], [3000, false], [4000, true], [6000, false],
    ]);
  });

  test('sets aside a browser debugging port, unless it announced itself', () => {
    const placed = placeDevServerCandidates({
      candidates: [
        { ...server(9222, '/wt/app/feature'), command: 'Google Chrome H' },
        { ...server(9223, '/wt/app/feature'), command: 'Arc' },
        { ...server(5174, '/wt/app/feature'), command: 'arc-api' },
        { ...server(9224, '/wt/app/feature', true), command: 'Chromium' },
        { ...server(5173, '/wt/app/feature'), command: 'node' },
      ],
      folders,
      directory: '/wt/app/feature',
    });
    expect(placed.map((entry) => [entry.port, entry.browserProcess])).toEqual([
      [9224, false], [5173, false], [5174, false], [9222, true], [9223, true],
    ]);
  });

  test('groups servers by work folder in placement order, unplaced last', () => {
    const groups = groupDevServersByFolder(place([
      server(3000, '/work/site'),
      server(4000),
      server(5000, '/work/app'),
      server(6000, '/wt/app/feature'),
      server(6001, '/wt/app/feature/web'),
    ]));
    expect(groups.map((group) => [group.folderName, group.servers.map((entry) => entry.port)])).toEqual([
      ['feature', [6000, 6001]],
      ['app', [5000]],
      ['site', [3000]],
      [null, [4000]],
    ]);
  });

  test('counts the panel folder as a work folder when no list knows it', () => {
    const [placed] = placeDevServerCandidates({
      candidates: [server(5173, '/scratch/new-thing')],
      folders,
      directory: '/scratch/new-thing',
    });
    expect(placed?.outsideWork).toBe(false);
  });
});
