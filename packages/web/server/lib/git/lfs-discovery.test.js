import { describe, expect, it } from 'vitest';
import { createLfsFileScanner, discoverLfs, parseLfsPointer, scanLfsPushObjects, resolveLfsPushConfig, LFS_CHECKOUT_LIMITS, LFS_DISCOVERY_LIMITS } from './lfs-discovery.js';

const OID = 'a'.repeat(64);
const pointer = (size = 42) => [
  'version https://git-lfs.github.com/spec/v1',
  `oid sha256:${OID}`,
  `size ${size}`,
  '',
].join('\n');
const configOutput = (records) => records.map(([key, value]) => `${key}\n${value}\0`).join('');
const attributesOutput = (records) => records.map(([path, value]) => `${path}\0filter\0${value}\0`).join('');
const canonicalFilters = [
  ['filter.lfs.clean', 'git-lfs clean -- %f'],
  ['filter.lfs.smudge', 'git-lfs smudge -- %f'],
  ['filter.lfs.process', 'git-lfs filter-process'],
  ['filter.lfs.required', 'true'],
];

const input = (overrides = {}) => ({
  attributesOutput: attributesOutput([['assets/model.bin', 'lfs']]),
  pointerSamples: [{ path: 'assets/model.bin', content: pointer() }],
  gitRemoteName: 'origin',
  gitRemoteUrl: 'https://example.com/team/repository.git',
  lfsBinaryAvailable: true,
  ...overrides,
});

const scanFixture = (files, { attribute = () => 'unspecified', transform = (_args, output) => output } = {}) => {
  const calls = [];
  const objects = new Map(files.map((file, index) => [String(index + 1).padStart(40, '0'), file]));
  const byPath = new Map([...objects].map(([oid, file]) => [file.path, { oid, file }]));
  const query = async (args, data) => {
    calls.push({ args, bytes: data.length });
    const paths = data.toString().slice(0, -1).split(args[0] === 'check-attr' ? '\0' : '\n');
    let output;
    if (args[0] === 'check-attr') {
      output = Buffer.from(attributesOutput(paths.map((file) => [file, attribute(file)])));
    } else if (args[1] === '--batch-check') {
      output = Buffer.from(paths.map((ref) => {
        const file = objects.get(ref);
        return `${ref} ${file.type ?? 'blob'} ${Buffer.byteLength(file.content)}\n`;
      }).join(''));
    } else {
      output = Buffer.concat(paths.flatMap((oid) => {
        const content = Buffer.from(objects.get(oid).content);
        expect(content.length).toBeLessThanOrEqual(LFS_DISCOVERY_LIMITS.maxPointerBytes);
        return [Buffer.from(`${oid} blob ${content.length}\n`), content, Buffer.from('\n')];
      }));
    }
    const response = transform(args, output, calls.length);
    expect(response.length).toBeLessThanOrEqual(LFS_CHECKOUT_LIMITS.maxBatchBytes);
    return response;
  };
  // Stage-zero index entries name an object id but no size, as `ls-files --stage` does.
  const indexEntries = new Map([...byPath].map(([path, { oid }]) => [path, { oid, type: 'blob' }]));
  const scanner = createLfsFileScanner(query);
  return { calls, query, scanner, indexEntries,
    run: async () => {
      await scanner.scanBatch(files.map((file) => file.path), indexEntries);
      return scanner.result();
    },
    runPush: () => scanLfsPushObjects(Buffer.from([...objects.keys()].map((oid) => `${oid}\n`).join('')), query) };
};

describe('LFS publication discovery', () => {
  it('scans 10000 reachable objects in bounded batches, including a late pointer and duplicate LFS OIDs', async () => {
    const files = Array.from({ length: 10_000 }, (_, index) => ({ path: `file-${index}`, content: 'ordinary' }));
    files[9_998].content = pointer();
    files[9_999].content = pointer();
    const fixture = scanFixture(files);
    expect(await fixture.runPush()).toEqual([{ oid: OID, size: 42 }]);
    expect(fixture.calls).toHaveLength(2 * Math.ceil(10_000 / LFS_DISCOVERY_LIMITS.fileBatchSize));
  });

  it('does not read large blobs or non-blob objects and tolerates small binary content', async () => {
    const fixture = scanFixture([
      { path: 'large', content: Buffer.alloc(2048) }, { path: 'binary', content: Buffer.from([0, 255, 254]) },
      { path: 'tree', type: 'tree', content: pointer() }, { path: 'commit', type: 'commit', content: pointer() },
    ]);
    expect(await fixture.runPush()).toEqual([]);
    expect(fixture.calls).toHaveLength(2);
  });

  it.each(['--batch-check', '--batch'])('rejects incomplete push %s output', async (command) => {
    const fixture = scanFixture([{ path: 'file', content: pointer() }], {
      transform: (args, output) => args.includes(command) ? output.subarray(0, -1) : output,
    });
    await expect(fixture.runPush()).rejects.toThrow();
  });

  it('rejects invalid and over-limit reachable object listings and pointer results', async () => {
    for (const listing of ['invalid\n', 'a'.repeat(40), 'a'.repeat(LFS_DISCOVERY_LIMITS.maxFilesBytes + 1)]) {
      await expect(scanLfsPushObjects(listing, async () => { throw new Error('must not query'); })).rejects.toMatchObject({ code: expect.stringContaining('LFS') });
    }
    const fixture = scanFixture(Array.from({ length: 257 }, (_, index) => ({
      path: `file-${index}`, content: pointer().replace(OID, index.toString(16).padStart(64, '0')),
    })));
    await expect(fixture.runPush()).rejects.toMatchObject({ code: 'LFS_DISCOVERY_LIMIT_EXCEEDED' });
  });

  it.each([
    [[], [], 'https://example.com/team/repository.git/info/lfs'],
    [[['lfs.url', 'https://committed.example/storage']], [], 'https://committed.example/storage'],
    [[['lfs.url', 'https://committed.example/storage']], [['lfs.url', 'https://effective.example/storage']], 'https://effective.example/storage'],
    [[['lfs.pushurl', 'https://push.example/storage']], [['lfs.url', 'https://effective.example/storage']], 'https://push.example/storage'],
    [[], [['remote.origin.lfspushurl', 'https://remote-push.example/storage']], 'https://remote-push.example/storage'],
    [[], [['remote.other.lfspushurl', 'https://unselected.example/storage']], 'https://example.com/team/repository.git/info/lfs'],
  ])('resolves upload authority with committed %j and effective %j', (committed, effective, expected) => {
    expect(resolveLfsPushConfig({ ...input(), lfsConfigOutput: configOutput(committed), effectiveConfigOutput: configOutput(effective) }).endpoint.endpoint).toBe(expected);
  });

  it('requires an explicit HTTPS LFS endpoint for SSH and rejects executable or unsafe configuration', () => {
    const config = { ...input({ gitRemoteUrl: 'git@example.com:team/repository.git' }), lfsConfigOutput: '', effectiveConfigOutput: '' };
    expect(resolveLfsPushConfig(config).endpoint).toBeNull();
    for (const records of [
      [['lfs.pushurl', 'ssh://git@example.com/storage']], [['lfs.pushurl', 'https://user:secret@example.com/storage']],
      [['lfs.customtransfer.bad.path', '/private/command']], [['lfs.standalonetransferagent', 'custom']],
      [['lfs.pushurl', 'https://push.example/storage/']],
    ]) expect(() => resolveLfsPushConfig({ ...config, effectiveConfigOutput: configOutput(records) })).toThrow();
  });
});

describe.each([['checkout', discoverLfs], ['publication', resolveLfsPushConfig]])('LFS configuration validation for %s', (_label, resolve) => {
  const read = (overrides) => resolve(input({ lfsConfigOutput: '', effectiveConfigOutput: '', ...overrides }));

  it.each([1, 2])('accepts %i copies of canonical effective filters', (copies) => {
    expect(() => read({ effectiveConfigOutput: configOutput(Array.from({ length: copies }, () => canonicalFilters).flat()) })).not.toThrow();
  });

  it.each(['filter.lfs.clean', 'filter.lfs.smudge', 'filter.lfs.process'])('rejects conflicting %s values in either order', (key) => {
    const canonical = canonicalFilters.find(([filter]) => filter === key);
    for (const records of [[canonical, [key, 'sh -c unsafe']], [[key, 'sh -c unsafe'], canonical]]) {
      expect(() => read({ effectiveConfigOutput: configOutput(records) }))
        .toThrow(expect.objectContaining({ code: 'INVALID_LFS_DISCOVERY_INPUT' }));
    }
  });

  it.each(['filter.lfs.clean', 'filter.lfs.smudge', 'filter.lfs.process'])('rejects identical unsafe %s values', (key) => {
    const record = [key, 'sh -c unsafe'];
    expect(() => read({ effectiveConfigOutput: configOutput([record, record]) }))
      .toThrow(expect.objectContaining({ code: 'INVALID_LFS_DISCOVERY_INPUT' }));
  });

  it.each([
    ['lfs.customtransfer.bad.path', '/tmp/program'],
    ['lfs.customtransfer.bad.args', '--execute'],
    ['lfs.standalonetransferagent', 'custom'],
  ])('rejects %s alongside repeated canonical filters', (key, value) => {
    expect(() => read({ effectiveConfigOutput: configOutput([...canonicalFilters, ...canonicalFilters, [key, value]]) }))
      .toThrow(expect.objectContaining({ code: 'UNSAFE_LFS_EXECUTABLE_CONFIG' }));
  });

  it.each(['lfs.url', 'lfs.pushurl', 'lfs.storage', 'remote.origin.lfsurl'])('keeps duplicate effective %s values strict', (key) => {
    const record = [key, 'https://example.com/storage'];
    expect(() => read({ effectiveConfigOutput: configOutput([record, record]) })).toThrow(`contains duplicate ${key}`);
  });

  it('keeps duplicate committed metadata strict', () => {
    const record = ['lfs.url', 'https://example.com/storage'];
    expect(() => read({ lfsConfigOutput: configOutput([record, record]) })).toThrow('contains duplicate lfs.url');
  });

  it('rejects repeated non-canonical required settings', () => {
    const record = ['filter.lfs.required', 'false'];
    expect(() => read({ effectiveConfigOutput: configOutput([record, record]) })).toThrow('contains duplicate filter.lfs.required');
  });

  it.each(['constructor', '__proto__'])('keeps inherited filter name %s rejected', (key) => {
    expect(() => read({ effectiveConfigOutput: configOutput([[key, 'value']]) }))
      .toThrow(expect.objectContaining({ code: 'UNSAFE_LFS_EXECUTABLE_CONFIG' }));
    expect(() => read({ effectiveConfigOutput: configOutput([[key, 'value'], [key, 'value']]) }))
      .toThrow(expect.objectContaining({ code: 'INVALID_LFS_DISCOVERY_INPUT' }));
  });

  it.each([
    ['filter.lfs.clean\ngit-lfs clean -- %f', 'incomplete'],
    ['filter.lfs.clean\0', 'malformed'],
    ['filter.lfs.clean\n\0', 'malformed'],
  ])('rejects invalid effective config %j', (output, message) => {
    expect(() => read({ effectiveConfigOutput: output })).toThrow(message);
  });
});

describe('incremental LFS file discovery', () => {
  it('processes an unbounded listing in bounded file batches', async () => {
    const files = Array.from({ length: 10_000 }, (_, index) => ({ path: `file-${index}`, content: 'ordinary' }));
    files.push({ path: 'late-pointer', content: pointer() });
    const fixture = scanFixture(files);
    const { scanner } = fixture;
    for (let offset = 0; offset < files.length; offset += 37) {
      await scanner.scanBatch(files.slice(offset, offset + 37).map((file) => file.path), fixture.indexEntries);
    }
    expect(scanner.result().pointerSamples.map((sample) => sample.path)).toEqual(['late-pointer']);
    expect(fixture.calls.every((call) => call.bytes <= LFS_DISCOVERY_LIMITS.maxBatchBytes)).toBe(true);
  });

  it('resolves sizes of stage-zero object ids through cat-file --batch-check', async () => {
    const files = Array.from({ length: 2_000 }, (_, index) => ({ path: `file-${index}`, content: `ordinary ${index}` }));
    files.push({ path: 'late-pointer', content: pointer() });
    const inputs = [];
    const fixture = scanFixture(files);
    const query = async (args, data) => {
      if (args[1] === '--batch-check') inputs.push(data.toString());
      return fixture.query(args, data);
    };
    const scanner = createLfsFileScanner(query);
    await scanner.scanBatch(files.map((file) => file.path), fixture.indexEntries);
    expect(scanner.result().pointerSamples.map((sample) => sample.path)).toEqual(['late-pointer']);
    expect(inputs).toHaveLength(Math.ceil(files.length / LFS_CHECKOUT_LIMITS.fileBatchSize));
    const asked = inputs.join('').split('\n').filter(Boolean);
    expect(asked).toEqual(files.map((file) => fixture.indexEntries.get(file.path).oid));
    expect(asked.some((ref) => ref.startsWith('HEAD:'))).toBe(false);
  });

  it('rejects a tracked file without an index object id before querying Git', async () => {
    let queried = false;
    const scanner = createLfsFileScanner(async () => { queried = true; });
    await expect(scanner.scanBatch(['file'], new Map())).rejects.toMatchObject({ code: 'INVALID_LFS_DISCOVERY_INPUT' });
    expect(queried).toBe(false);
  });

  it('covers 10000 ordinary paths with bounded batches and no retained samples', async () => {
    const fixture = scanFixture(Array.from({ length: 10_000 }, (_, index) => ({ path: `file-${index}`, content: `ordinary ${index}` })));
    expect(await fixture.run()).toEqual({ attributesOutput: '', pointerSamples: [], pointerScanComplete: true });
    expect(fixture.calls.length).toBeLessThanOrEqual(6);
    expect(fixture.calls.every((call) => call.bytes <= LFS_CHECKOUT_LIMITS.maxBatchBytes)).toBe(true);
  });

  it.each([false, true])('finds a late unattributed pointer among binary and large blobs, attributes=%s', async (withAttributes) => {
    const large = Buffer.alloc(32 * 1024, 120);
    const files = Array.from({ length: LFS_CHECKOUT_LIMITS.fileBatchSize + 1 }, (_, index) => ({
      path: `file ${index}`, content: index % 2 ? Buffer.from([0, 255, 254, 10, 0]) : large,
    }));
    files.push({ path: 'late-pointer', content: pointer() });
    const fixture = scanFixture(files, { attribute: (file) => withAttributes && file === 'file 0' ? 'lfs' : 'unspecified' });
    const result = discoverLfs(input(await fixture.run()));
    expect(result.needed).toBe(true);
    expect(result.pointers).toEqual([{ path: 'late-pointer', oid: OID, size: 42 }]);
    expect(result.attributePaths).toEqual(withAttributes ? ['file 0'] : []);
    // Two file batches, three Git calls each: attributes, sizes, small blob contents.
    expect(fixture.calls).toHaveLength(6);
  });

  it('splits oversized attribute responses and still checks the last blob', async () => {
    const files = Array.from({ length: 6_316 }, (_, index) => ({
      path: String(index).padStart(300, 'x'), content: index === 6_315 ? pointer() : 'ordinary',
    }));
    const fixture = scanFixture(files, {
      attribute: (file) => 'a'.repeat(Number(file.slice(-4)) >= 6312 ? 100 : 23),
      transform: (args, output) => {
        if (args[0] === 'check-attr' && output.length > LFS_CHECKOUT_LIMITS.maxBatchBytes) {
          throw Object.assign(new Error('Output too large'), { code: 'LFS_DISCOVERY_LIMIT_EXCEEDED' });
        }
        return output;
      },
    });
    expect((await fixture.run()).pointerSamples.map(({ path }) => path)).toEqual([files.at(-1).path]);
    expect(fixture.calls.filter(({ args }) => args[0] === 'check-attr')).toHaveLength(3);
  });

  it('treats an empty filter value from `filter=` as not LFS', async () => {
    const fixture = scanFixture([
      { path: 'docs/small.pdf', content: 'ordinary' },
      { path: 'docs/large.pdf', content: 'ordinary' },
    ], { attribute: (file) => file === 'docs/small.pdf' ? '' : 'lfs' });
    expect(discoverLfs(input(await fixture.run())).attributePaths).toEqual(['docs/large.pdf']);
  });

  it('skips large blobs and absent superproject gitlink objects without fetching content', async () => {
    const fixture = scanFixture([{ path: 'large', content: Buffer.alloc(2 * 1024 * 1024) }]);
    expect(await fixture.run()).toMatchObject({ pointerScanComplete: true, pointerSamples: [] });
    expect(fixture.calls).toHaveLength(2);
    const gitlinkScanner = createLfsFileScanner(async () => { throw new Error('gitlink must not be queried'); }, ['vendor/child']);
    await gitlinkScanner.scanBatch(['vendor/child'], new Map());
    expect(gitlinkScanner.result()).toEqual({ pointerScanComplete: true, pointerSamples: [], attributesOutput: '' });
  });

  it.each(['check-attr', '--batch-check', '--batch'])('rejects truncated %s output', async (command) => {
    const fixture = scanFixture([{ path: 'file', content: 'ordinary' }], {
      transform: (args, output) => args.includes(command) ? output.subarray(0, -1) : output,
    });
    await expect(fixture.run()).rejects.toThrow();
  });

  it.each(['missing', 'other-object', 'other-type', 'wrong-oid', 'extra-content'])('rejects invalid object responses: %s', async (mode) => {
    const fixture = scanFixture([{ path: 'file', content: 'ordinary' }], {
      transform: (args, output) => {
        if (mode === 'missing' && args[1] === '--batch-check') return Buffer.from(`${'1'.padStart(40, '0')} missing\n`);
        if (mode === 'other-object' && args[1] === '--batch-check') return Buffer.from(`${'f'.repeat(40)} blob 8\n`);
        if (mode === 'other-type' && args[1] === '--batch-check') return Buffer.from(`${'1'.padStart(40, '0')} commit 8\n`);
        if (args[1] !== '--batch') return output;
        if (mode === 'wrong-oid') return Buffer.from(output.toString().replace(/^0/, 'f'));
        if (mode === 'extra-content') return Buffer.concat([output, Buffer.from('unexpected')]);
        return output;
      },
    });
    await expect(fixture.run()).rejects.toThrow();
  });

  it.each([257, 3_000])('accepts %i LFS files with long paths and keeps bounded evidence', async (count) => {
    const directory = `assets/${'deeply-nested-directory/'.repeat(8)}`;
    const files = Array.from({ length: count }, (_, index) => ({ path: `${directory}file-${index}.bin`, content: pointer() }));
    const fixture = scanFixture(files, { attribute: () => 'lfs' });
    const scan = await fixture.run();
    expect(scan.pointerSamples).toHaveLength(LFS_DISCOVERY_LIMITS.maxPointerSamples);
    expect(Buffer.byteLength(scan.attributesOutput)).toBeLessThanOrEqual(LFS_DISCOVERY_LIMITS.maxAttributesBytes);
    const result = discoverLfs(input(scan));
    expect(result.needed).toBe(true);
    expect(result.attributePaths).toHaveLength(LFS_DISCOVERY_LIMITS.maxPublicRecords);
  });

  it('keeps a pattern-attributed LFS checkout bounded and derives its SSH hydration endpoint', async () => {
    const files = Array.from({ length: 1_500 }, (_, index) => ({
      path: `assets/model-${index}.glb`,
      content: pointer().replace(OID, index.toString(16).padStart(64, '0')),
    }));
    files.push({ path: 'docs/notes.txt', content: 'ordinary' });
    const fixture = scanFixture(files, {
      attribute: (file) => file.endsWith('.glb') ? 'lfs' : 'unspecified',
    });
    const scan = await fixture.run();
    expect(scan.pointerSamples).toHaveLength(LFS_DISCOVERY_LIMITS.maxPointerSamples);
    expect(Buffer.byteLength(scan.attributesOutput)).toBeLessThanOrEqual(LFS_DISCOVERY_LIMITS.maxAttributesBytes);
    const result = discoverLfs(input({ ...scan, gitRemoteUrl: 'git@github.com:GaryBer/anna.git' }));
    expect(result.needed).toBe(true);
    expect(result.attributePaths).toHaveLength(LFS_DISCOVERY_LIMITS.maxPublicRecords);
    expect(result.endpoint).toMatchObject({
      status: 'resolved',
      source: 'git-remote',
      candidate: { endpoint: 'https://github.com/GaryBer/anna.git/info/lfs' },
    });
  });

  it('validates every pointer, including those past the kept samples', async () => {
    const files = Array.from({ length: 1_500 }, (_, index) => ({ path: `file-${index}`, content: pointer() }));
    files.push({ path: 'late-broken', content: pointer().replace('size 42', 'size forty-two') });
    await expect(scanFixture(files).run()).rejects.toMatchObject({ code: 'INVALID_LFS_DISCOVERY_INPUT' });
  });

  it('does not query unsafe or oversized paths', async () => {
    for (const file of ['../secret', 'file\ncommand', 'x'.repeat(LFS_DISCOVERY_LIMITS.maxBatchBytes)]) {
      let queried = false;
      const scanner = createLfsFileScanner(async () => { queried = true; });
      await expect(scanner.scanBatch([file], new Map([[file, { oid: 'a'.repeat(40), type: 'blob' }]]))).rejects.toThrow();
      expect(queried).toBe(false);
    }
  });
});

describe('Git LFS discovery', () => {
  it('validates pointers and derives a separate HTTPS endpoint authority', () => {
    expect(parseLfsPointer(pointer())).toEqual({ oid: OID, size: 42 });
    expect(parseLfsPointer('ordinary file content')).toBeNull();

    const result = discoverLfs(input({ effectiveConfigOutput: configOutput(canonicalFilters) }));
    expect(result).toMatchObject({
      needed: true,
      attributePaths: ['assets/model.bin'],
      pointers: [{ path: 'assets/model.bin', oid: OID, size: 42 }],
      endpoint: {
        status: 'resolved',
        source: 'git-remote',
        candidate: {
          endpoint: 'https://example.com/team/repository.git/info/lfs',
          relationship: { sameHost: true, samePort: true, path: 'descendant' },
        },
      },
      client: { status: 'available' },
    });
  });

  it('requires the clean filter only when checkout has pointers to replace', () => {
    expect(discoverLfs(input()).client.status).toBe('missing');
    expect(discoverLfs(input({ pointerScanComplete: false, pointerSamples: [] })).client.status).toBe('missing');
    const attributeOnly = discoverLfs(input({ pointerSamples: [{ path: 'assets/model.bin', content: 'ordinary blob' }] }));
    expect(attributeOnly).toMatchObject({ needed: true, pointers: [], client: { status: 'available' } });
  });

  it('adds .git to the LFS endpoint of an HTTPS remote without it, as Git LFS does', () => {
    for (const gitRemoteUrl of ['https://example.com/team/repository', 'https://example.com/team/repository.git']) {
      expect(discoverLfs(input({ gitRemoteUrl })).endpoint.candidate.endpoint)
        .toBe('https://example.com/team/repository.git/info/lfs');
      expect(resolveLfsPushConfig({ ...input({ gitRemoteUrl }), lfsConfigOutput: '', effectiveConfigOutput: '' }).endpoint.endpoint)
        .toBe('https://example.com/team/repository.git/info/lfs');
    }
  });

  it('derives the LFS endpoint of an HTTPS remote that names a user without the name', () => {
    const gitRemoteUrl = 'https://myorg@dev.azure.com/myorg/app/_git/app';
    expect(discoverLfs(input({ gitRemoteUrl })).endpoint.candidate.endpoint)
      .toBe('https://dev.azure.com/myorg/app/_git/app.git/info/lfs');
    expect(resolveLfsPushConfig({ ...input({ gitRemoteUrl }), lfsConfigOutput: '', effectiveConfigOutput: '' }).endpoint.endpoint)
      .toBe('https://dev.azure.com/myorg/app/_git/app.git/info/lfs');
  });

  it('uses explicit .lfsconfig authority before remote-specific input', () => {
    const result = discoverLfs(input({
      lfsConfigOutput: configOutput([['lfs.url', 'https://lfs.example.net/storage/repository']]),
      remoteLfsUrls: [{ remote: 'origin', url: 'https://ignored.example.com/repository' }],
    }));

    expect(result.endpoint).toMatchObject({
      status: 'resolved',
      source: 'lfsconfig',
      candidate: {
        endpoint: 'https://lfs.example.net/storage/repository',
        relationship: { sameHost: false, path: 'unrelated' },
      },
    });
    expect(result.needed).toBe(true);
  });

  it('honours a local git config lfs.url over the committed .lfsconfig', () => {
    const result = discoverLfs(input({
      lfsConfigOutput: configOutput([['lfs.url', 'https://committed.example.net/repository']]),
      effectiveConfigOutput: configOutput([['lfs.url', 'https://local.example.net/repository']]),
    }));
    expect(result.endpoint).toMatchObject({
      status: 'resolved', source: 'git-config', candidate: { endpoint: 'https://local.example.net/repository' },
    });
    const withoutCommitted = discoverLfs(input({
      effectiveConfigOutput: configOutput([['lfs.url', 'https://local.example.net/repository']]),
      remoteLfsUrls: [{ remote: 'origin', url: 'https://remote.example.net/repository' }],
    }));
    expect(withoutCommitted.endpoint).toMatchObject({ candidate: { endpoint: 'https://local.example.net/repository' } });
  });

  it.each([
    ['git@github.com:GaryBer/anna.git', 'https://github.com/GaryBer/anna.git/info/lfs'],
    ['ssh://git@github.com/GaryBer/anna.git', 'https://github.com/GaryBer/anna.git/info/lfs'],
    ['ssh://git@github.com:2222/GaryBer/anna.git', 'https://github.com/GaryBer/anna.git/info/lfs'],
    ['git@example.com:repository', 'https://example.com/repository.git/info/lfs'],
    ['ssh://git@example.com/group/repository', 'https://example.com/group/repository.git/info/lfs'],
    ['ssh://git@example.com/group/re%23po.git', 'https://example.com/group/re%23po.git/info/lfs'],
    ['ssh://git@example.com/group/%252e%252e/evil.git', 'https://example.com/group/%252e%252e/evil.git/info/lfs'],
  ])('derives the HTTPS LFS endpoint Git LFS uses for SSH remote %s', (gitRemoteUrl, expected) => {
    const result = discoverLfs(input({ gitRemoteUrl }));
    expect(result.endpoint).toMatchObject({
      status: 'resolved',
      source: 'git-remote',
      candidate: { kind: 'https', endpoint: expected },
    });
  });

  it('keeps an explicit HTTPS LFS endpoint ahead of the SSH-derived one', () => {
    const result = discoverLfs(input({
      gitRemoteUrl: 'git@github.com:GaryBer/anna.git',
      lfsConfigOutput: configOutput([['lfs.url', 'https://lfs.example.net/storage']]),
    }));
    expect(result.endpoint).toMatchObject({
      status: 'resolved', source: 'lfsconfig', candidate: { endpoint: 'https://lfs.example.net/storage' },
    });
  });

  it('supports an HTTPS LFS endpoint with an SSH Git remote and exposes cross-host facts', () => {
    const result = discoverLfs(input({
      gitRemoteUrl: 'git@git.example.com:team/repository.git',
      remoteLfsUrls: [{ remote: 'origin', url: 'https://media.example.net/team/repository' }],
      lfsBinaryAvailable: false,
    }));

    expect(result.endpoint).toMatchObject({
      status: 'resolved',
      source: 'remote',
      candidate: {
        kind: 'https',
        endpoint: 'https://media.example.net/team/repository',
        relationship: { sameHost: false, samePort: true, path: 'sibling' },
      },
    });
    expect(result.client).toEqual({
      status: 'missing', code: 'GIT_LFS_CLIENT_MISSING', action: 'install-git-lfs',
    });
    expect(JSON.stringify(result)).not.toMatch(/credential|password|token/i);
  });

  it('returns typed unresolved SSH authority and not-required client states', () => {
    const result = discoverLfs(input({
      attributesOutput: '',
      pointerSamples: [{ path: 'README.md', content: 'plain text' }],
      gitRemoteUrl: 'ssh://git@example.com/team/repository.git',
      lfsBinaryAvailable: false,
    }));
    expect(result.needed).toBe(false);
    expect(result.endpoint).toEqual({ status: 'unresolved', reason: 'ssh-git-remote' });
    expect(result.client).toEqual({ status: 'not-required' });
  });

  it('never reports not-needed when pointer sampling is incomplete', () => {
    expect(() => discoverLfs(input({
      attributesOutput: '',
      pointerSamples: [{ path: 'README.md', content: 'plain text' }],
      pointerScanComplete: false,
    }))).toThrow(expect.objectContaining({ code: 'LFS_DISCOVERY_LIMIT_EXCEEDED' }));
  });

  it.each([
    ['bad oid', pointer().replace(OID, 'abc')],
    ['negative size', pointer().replace('size 42', 'size -1')],
    ['duplicate oid', pointer().replace('size 42', `oid sha256:${OID}\nsize 42`)],
    ['wrong order', pointer().replace(`oid sha256:${OID}\nsize 42`, `size 42\noid sha256:${OID}`)],
    ['wrong pointer version', pointer().replace('/spec/v1', '/spec/v2')],
    ['CRLF', pointer().replaceAll('\n', '\r\n')],
  ])('rejects malformed pointer: %s', (_label, content) => {
    expect(() => parseLfsPointer(content)).toThrow('malformed');
  });

  it.each([
    'http://example.com/repository.git/info/lfs',
    'file:///tmp/lfs',
    'https://user:secret@example.com/lfs',
    'https://example.com/lfs?token=secret',
    'ext::run-command',
  ])('rejects malformed or unsafe LFS endpoint %s', (url) => {
    expect(() => discoverLfs(input({
      lfsConfigOutput: configOutput([['lfs.url', url]]),
    }))).toThrow('LFS endpoint');
  });

  it.each([
    ['lfs.customtransfer.bad.path', '/tmp/program'],
    ['lfs.customtransfer.bad.args', '--execute'],
    ['lfs.standalonetransferagent', 'custom'],
    ['filter.lfs.process', 'sh -c bad'],
    ['filter.lfs.clean', '/tmp/filter %f'],
  ])('rejects executable transfer configuration %s', (key, value) => {
    expect(() => discoverLfs(input({
      effectiveConfigOutput: configOutput([[key, value]]),
    }))).toThrow(expect.objectContaining({ code: 'UNSAFE_LFS_EXECUTABLE_CONFIG' }));
  });

  it('accepts canonical LFS filters but rejects unsupported repository config keys', () => {
    expect(() => discoverLfs(input({
      effectiveConfigOutput: configOutput([
        ['filter.lfs.process', 'git-lfs filter-process'],
        ['filter.lfs.clean', 'git-lfs clean -- %f'],
        ['filter.lfs.smudge', 'git-lfs smudge -- %f'],
      ]),
    }))).not.toThrow();
    expect(() => discoverLfs(input({
      lfsConfigOutput: configOutput([['core.sshCommand', 'bad']]),
    }))).toThrow('Unsupported .lfsconfig key');
  });

  it.each([
    ['the canonical filter, which the checkout gets', canonicalFilters, 'git-lfs clean -- %f'],
    ['no LFS filter, so the checkout gets none', [], null],
    ['an LFS extension git-lfs would run, so the checkout gets none', [...canonicalFilters, ['lfs.extension.custom.clean', 'program %f']], null],
  ])('reads the person\'s LFS clean filter for the checkout: %s', (_label, records, cleanFilter) => {
    expect(discoverLfs(input({ effectiveConfigOutput: configOutput(records) })).cleanFilter).toBe(cleanFilter);
  });

  it('rejects incomplete attributes/config output and unsafe paths', () => {
    expect(() => discoverLfs(input({ attributesOutput: 'asset.bin\0filter\0lfs' }))).toThrow('incomplete');
    expect(() => discoverLfs(input({ lfsConfigOutput: 'lfs.url\nhttps://example.com/lfs' }))).toThrow('incomplete');
    expect(() => discoverLfs(input({
      pointerSamples: [{ path: '../secret', content: pointer() }],
    }))).toThrow('path is unsafe');
    expect(() => discoverLfs(input({
      remoteLfsUrls: [{ remote: 'backup', url: 'http://example.com/unsafe' }],
    }))).toThrow('LFS endpoint');
  });

  it('enforces attribute, config, pointer, sample, remote, and public-record bounds', () => {
    expect(() => discoverLfs(input(), { maxAttributesBytes: 2 })).toThrow(expect.objectContaining({
      code: 'LFS_DISCOVERY_LIMIT_EXCEEDED',
    }));
    expect(() => discoverLfs(input({
      lfsConfigOutput: configOutput([['lfs.url', 'https://example.com/lfs']]),
    }), { maxConfigBytes: 2 })).toThrow(expect.objectContaining({ code: 'LFS_DISCOVERY_LIMIT_EXCEEDED' }));
    expect(() => discoverLfs(input(), { maxPointerBytes: 2 })).toThrow(expect.objectContaining({
      code: 'LFS_DISCOVERY_LIMIT_EXCEEDED',
    }));
    expect(() => discoverLfs(input(), { maxPointerSamples: 0 })).toThrow(expect.objectContaining({
      code: 'LFS_DISCOVERY_LIMIT_EXCEEDED',
    }));
    expect(() => discoverLfs(input({
      remoteLfsUrls: [{ remote: 'origin', url: 'https://example.com/lfs' }],
    }), { maxRemoteUrls: 0 })).toThrow(expect.objectContaining({ code: 'LFS_DISCOVERY_LIMIT_EXCEEDED' }));
    expect(() => discoverLfs(input(), { maxPublicRecords: 0 })).toThrow(expect.objectContaining({
      code: 'LFS_DISCOVERY_LIMIT_EXCEEDED',
    }));
  });
});
