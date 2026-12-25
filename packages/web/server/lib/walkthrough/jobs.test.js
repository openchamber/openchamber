import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TEMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'walkthrough-jobs-'));
process.env.OPENCHAMBER_DATA_DIR = TEMP_DATA_DIR;

// Mocking git rather than this module's own source loading: fewer of our own
// seams faked means the test exercises the real digest and prompt path.
vi.mock('../git/service.js', () => ({
  getRepositoryRoot: vi.fn(async () => '/repo'),
  getDiff: vi.fn(),
  getRangeDiff: vi.fn(),
  getUntrackedDiffs: vi.fn(async () => []),
  listUntrackedPaths: vi.fn(async () => []),
}));
vi.mock('../small-model/index.js', () => ({
  describeSmallModel: vi.fn(),
  generateSmallModelText: vi.fn(),
}));
const {
  generateWalkthrough,
  getWalkthrough,
  cancelWalkthroughGeneration,
  isGenerating,
  getGenerationStage,
  __testing: walkthroughTesting,
} = await import('./index.js');
const { describeSmallModel, generateSmallModelText } = await import('../small-model/index.js');
const { getDiff } = await import('../git/service.js');

// bun's vitest shim has no `vi.waitFor`.
const waitFor = async (predicate, { timeout = 2_000, interval = 5 } = {}) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (predicate()) return;
    if (Date.now() > deadline) throw new Error('waitFor timed out');
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
};

const SOURCE = { kind: 'working-tree', scope: 'all' };
const PR_SOURCE = { kind: 'pr', number: 22 };
const PR_CONTEXT = {
  provider: 'github',
  instance: 'github.com',
  accountId: 'github.com#7',
  repositoryId: 'repo-1',
  bindingRevision: 4,
  directory: '/repo',
  primaryRemote: 'upstream',
};

const PATCH = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,1 +1,2 @@
+const added = true;
`;

const RESPONSE = JSON.stringify({
  title: 'Change',
  focus: 'why',
  chapters: [{
    title: 'Data',
    icon: 'doc',
    blurb: '',
    stops: [{ title: 'Adds a flag', hunks: ['h1'], importance: 'normal', prose: 'It adds a flag.' }],
  }],
});

describe('generation jobs', () => {
  beforeEach(() => {
    fs.rmSync(path.join(TEMP_DATA_DIR, 'walkthroughs'), { recursive: true, force: true });
    describeSmallModel.mockResolvedValue({
      providerID: 'anthropic',
      modelID: 'claude-haiku-4-5',
      source: 'config',
      inputCharBudget: 1_000_000,
      inputTokenCap: null,
      structuredOutput: true,
    });
    getDiff.mockImplementation(async (_dir, options) => (options?.staged ? '' : PATCH));
    generateSmallModelText.mockReset();
  });

  afterEach(async () => {
    if (isGenerating('/repo', 'working-tree:all')) {
      await cancelWalkthroughGeneration({ directory: '/repo', source: SOURCE }).catch(() => {});
    }
  });

  afterAll(() => {
    fs.rmSync(TEMP_DATA_DIR, { recursive: true, force: true });
  });

  it('resolves the model on the composer provider and model it was given', async () => {
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });

    await generateWalkthrough({ directory: '/repo', source: SOURCE, providerID: 'anthropic', modelID: 'claude-opus-5' });

    expect(describeSmallModel.mock.calls.at(-1)[0]).toMatchObject({ directory: '/repo', preferredProviderID: 'anthropic', preferredModelID: 'claude-opus-5' });
  });

  it('runs the saved walkthrough model at its saved thinking level, and a model picked for one review at its own', async () => {
    const settingsFile = path.join(TEMP_DATA_DIR, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({
      walkthroughModelOverride: 'anthropic/claude-sonnet-5',
      walkthroughModelVariant: 'high',
    }));
    describeSmallModel.mockResolvedValue({
      providerID: 'anthropic',
      modelID: 'claude-sonnet-5',
      variant: 'high',
      source: 'request',
      inputCharBudget: 1_000_000,
      inputTokenCap: null,
      structuredOutput: true,
    });
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });
    try {
      await generateWalkthrough({ directory: '/repo', source: SOURCE, force: true });
      expect(describeSmallModel.mock.calls.at(-1)[0]).toMatchObject({ overrideModel: 'anthropic/claude-sonnet-5', overrideVariant: 'high' });
      expect(generateSmallModelText.mock.calls.at(-1)[0]).toMatchObject({ model: 'anthropic/claude-sonnet-5', variant: 'high' });

      await generateWalkthrough({ directory: '/repo', source: SOURCE, force: true, model: 'openai/gpt-5.6' });
      expect(describeSmallModel.mock.calls.at(-1)[0]).toMatchObject({ overrideModel: 'openai/gpt-5.6', overrideVariant: undefined });
    } finally {
      fs.rmSync(settingsFile, { force: true });
    }
  });

  it('runs a second request against the same job instead of paying twice', async () => {
    let release;
    generateSmallModelText.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ text: RESPONSE });
    }));

    const first = generateWalkthrough({ directory: '/repo', source: SOURCE });
    // Let the first call reach the model before the second arrives, which is
    // what a refresh-then-press-again actually looks like.
    await waitFor(() => generateSmallModelText.mock.calls.length === 1);
    const second = generateWalkthrough({ directory: '/repo', source: SOURCE });

    release();
    const [a, b] = await Promise.all([first, second]);

    expect(generateSmallModelText).toHaveBeenCalledTimes(1);
    expect(a.walkthrough.title).toBe('Change');
    expect(b).toBe(a);
  });

  it('reports a running job so a returning client can show progress', async () => {
    let release;
    generateSmallModelText.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ text: RESPONSE });
    }));

    const running = generateWalkthrough({ directory: '/repo', source: SOURCE });
    await waitFor(() => isGenerating('/repo', 'working-tree:all'));

    release();
    await running;

    expect(isGenerating('/repo', 'working-tree:all')).toBe(false);
  });

  it('stops only on an explicit cancel', async () => {
    generateSmallModelText.mockImplementation(({ signal }) => new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));

    const running = generateWalkthrough({ directory: '/repo', source: SOURCE });
    await waitFor(() => isGenerating('/repo', 'working-tree:all'));

    expect(await cancelWalkthroughGeneration({ directory: '/repo', source: SOURCE }))
      .toEqual({ cancelled: true });
    await expect(running).rejects.toThrow();
    expect(isGenerating('/repo', 'working-tree:all')).toBe(false);
  });

  it('reports nothing to cancel when no job is running', async () => {
    expect(await cancelWalkthroughGeneration({ directory: '/repo', source: SOURCE }))
      .toEqual({ cancelled: false });
  });

  // The reserve and the request must be the same number: asking for more than
  // was subtracted from the input allowance overruns the context mid-answer.
  it('requests exactly the budget the model resolution reserved', async () => {
    describeSmallModel.mockResolvedValue({
      providerID: 'opencode-go',
      modelID: 'deepseek-v4-flash',
      source: 'config',
      inputCharBudget: 1_000_000,
      inputTokenCap: null,
      structuredOutput: true,
      outputTokens: 96_000,
      outputTokenLimit: 384_000,
    });
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });

    await generateWalkthrough({ directory: '/repo', source: SOURCE });

    expect(generateSmallModelText.mock.calls.at(-1)[0].maxOutputTokens).toBe(96_000);
  });

  it('serves the cache once the job has finished, without calling the model again', async () => {
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });

    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    generateSmallModelText.mockClear();

    const second = await generateWalkthrough({ directory: '/repo', source: SOURCE });

    expect(second.fromCache).toBe(true);
    expect(generateSmallModelText).not.toHaveBeenCalled();
  });

  // A name that is not UTF-8 shows in git's quotes, as a file literally named with them does.
  it('sends each hunk with the key of its file, so two files shown under one name stay apart', async () => {
    const patch = [String.raw`"a/\"bad\\200.ts\"" "b/\"bad\\200.ts\""`, String.raw`"a/bad\200.ts" "b/bad\200.ts"`]
      .map((names) => `diff --git ${names}\n@@ -1 +1 @@\n-one\n+two\n`).join('');
    getDiff.mockImplementation(async (_dir, options) => (options?.staged ? '' : patch));

    const { hunks } = await getWalkthrough({ directory: '/repo', source: SOURCE });

    expect(hunks.map(({ path, fileKey, legacyPath }) => [path, fileKey, legacyPath])).toEqual([
      [String.raw`"bad\200.ts"`, String.raw`\"bad\\200.ts\"`, undefined],
      [String.raw`"bad\200.ts"`, String.raw`bad\200.ts`, undefined],
    ]);
  });

  it('offers the previous spelling only for an unchanged file identity', async () => {
    const escaped = String.raw`caf\303\251.ts`;
    const hunk = '@@ -1 +1 @@\n-one\n+two\n';
    const ordinary = `diff --git "a/${escaped}" "b/${escaped}"\n${hunk}`;
    const compare = async (patch) => {
      getDiff.mockImplementation(async (_dir, options) => (options?.staged ? '' : patch));
      const result = await getWalkthrough({ directory: '/repo', source: SOURCE });
      return result.hunks[0]?.legacyPath;
    };
    expect(await compare(ordinary)).toBe(escaped);

    const literal = String.raw`caf\\303\\251.ts`;
    const modeOnly = `diff --git "a/${literal}" "b/${literal}"\nold mode 100644\nnew mode 100755\n`;
    expect(await compare(ordinary + modeOnly)).toBeUndefined();

    for (const operation of ['rename', 'copy']) {
      const moved = `diff --git a/old.ts "b/${escaped}"\n${operation} from old.ts\n${operation} to "${escaped}"\n${hunk}`;
      expect(await compare(moved)).toBeUndefined();
    }
  });

  it('passes shallowly checked cache metadata through and keeps malformed anchor failures', async () => {
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });
    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    const entries = path.join(TEMP_DATA_DIR, 'walkthroughs', 'entries');
    const file = path.join(entries, fs.readdirSync(entries)[0]);
    const entry = JSON.parse(fs.readFileSync(file, 'utf8'));
    entry.model = 37;
    entry.language = { unchecked: true };
    entry.generatedAt = ['timestamp'];
    fs.writeFileSync(file, JSON.stringify(entry));
    expect(await getWalkthrough({ directory: '/repo', source: SOURCE })).toMatchObject({
      model: 37, language: { unchecked: true }, generatedAt: ['timestamp'],
    });
    const uncheckedIds = [null, 7, { hunk: 'fake' }];
    fs.writeFileSync(file, JSON.stringify({
      ...entry, walkthrough: { chapters: [{ stops: [{ hunkIds: uncheckedIds }] }] },
    }));
    expect(await getWalkthrough({ directory: '/repo', source: SOURCE })).toMatchObject({
      isStale: true, missingHunkIds: uncheckedIds, staleStopIds: [undefined],
    });
    for (const [chapters, message] of [
      [[null], "Cannot read properties of null (reading 'stops')"],
      [[{}], 'chapter.stops is not iterable'],
      [[{ stops: [{ hunkIds: null }] }], "Cannot read properties of null (reading 'filter')"],
      [[{ stops: [{ hunkIds: 'h1' }] }], 'stop.hunkIds.filter is not a function'],
    ]) {
      fs.writeFileSync(file, JSON.stringify({ ...entry, walkthrough: { chapters } }));
      await expect(getWalkthrough({ directory: '/repo', source: SOURCE })).rejects.toThrow(message);
    }
  });

  // Asking another model about the same diff is asking for a second opinion;
  // handing it the first one under "the code has moved on" got a copy back.
  it('hands the previous narrative only to the same model and language after the code moved', async () => {
    const otherModel = {
      providerID: 'openai',
      modelID: 'gpt-5.6',
      source: 'request',
      inputCharBudget: 1_000_000,
      inputTokenCap: null,
      structuredOutput: true,
    };
    const sentPrompts = [];
    generateSmallModelText.mockImplementation(async ({ prompt }) => {
      sentPrompts.push(prompt);
      return { text: RESPONSE };
    });

    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    describeSmallModel.mockResolvedValueOnce(otherModel);
    await generateWalkthrough({ directory: '/repo', source: SOURCE, model: 'openai/gpt-5.6' });
    await generateWalkthrough({ directory: '/repo', source: SOURCE, language: 'uk' });
    expect(sentPrompts.some((prompt) => prompt.includes('A previous walkthrough'))).toBe(false);

    getDiff.mockImplementation(async (_dir, options) => (
      options?.staged ? '' : PATCH.replace('const added = true;', 'const added = false;')
    ));
    await generateWalkthrough({ directory: '/repo', source: SOURCE, language: 'uk' });
    expect(sentPrompts.at(-1)).toContain('A previous walkthrough');
  });

  it('sends the reader preferences from the walkthrough prompt override', async () => {
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });
    const readWalkthroughInstructions = vi.fn(async () => '  Point out every new dependency.  ');

    await generateWalkthrough({ directory: '/repo', source: SOURCE }, { readWalkthroughInstructions });

    expect(readWalkthroughInstructions).toHaveBeenCalledWith('/repo');
    expect(generateSmallModelText.mock.calls.at(-1)[0].system).toContain('<preferences>\nPoint out every new dependency.\n</preferences>');
  });

  it('refuses to generate without preferences it could not read, and still answers a read', async () => {
    generateSmallModelText.mockResolvedValue({ text: RESPONSE });
    const readWalkthroughInstructions = vi.fn(async () => { throw new Error('magic-prompts.json is not valid JSON'); });

    await expect(generateWalkthrough({ directory: '/repo', source: SOURCE }, { readWalkthroughInstructions }))
      .rejects.toMatchObject({ code: 'instructions-unreadable' });
    expect(generateSmallModelText).not.toHaveBeenCalled();

    const read = await getWalkthrough({ directory: '/repo', source: SOURCE }, { readWalkthroughInstructions });
    expect(read.readiness).toMatchObject({ ready: true });
  });

  it('isolates PR jobs, stages, cancellation, and cache results by bound read context', async () => {
    const secondContext = { ...PR_CONTEXT, accountId: 'github.com#8' };
    const getPullRequestDiff = vi.fn(async () => ({ patch: PATCH, meta: {} }));
    const releases = [];
    generateSmallModelText.mockImplementation(({ signal }) => new Promise((resolve, reject) => {
      releases.push(() => resolve({ text: RESPONSE }));
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));

    const first = generateWalkthrough(
      { directory: '/repo', source: PR_SOURCE, readContext: PR_CONTEXT },
      { getPullRequestDiff },
    );
    await waitFor(() => getGenerationStage('/repo', 'pr:22', PR_CONTEXT) === 'asking');
    const second = generateWalkthrough(
      { directory: '/repo', source: PR_SOURCE, readContext: secondContext },
      { getPullRequestDiff },
    );
    await waitFor(() => generateSmallModelText.mock.calls.length === 2);

    expect(getGenerationStage('/repo', 'pr:22', secondContext)).toBe('asking');
    expect(await cancelWalkthroughGeneration({ directory: '/repo', source: PR_SOURCE, readContext: PR_CONTEXT }))
      .toMatchObject({ cancelled: true, readContext: PR_CONTEXT });
    await expect(first).rejects.toThrow('aborted');
    expect(getGenerationStage('/repo', 'pr:22', secondContext)).toBe('asking');

    releases[1]();
    const result = await second;
    expect(result.readContext).toEqual(secondContext);

    generateSmallModelText.mockResolvedValue({ text: RESPONSE });
    generateSmallModelText.mockClear();
    const cached = await generateWalkthrough(
      { directory: '/repo', source: PR_SOURCE, readContext: secondContext },
      { getPullRequestDiff },
    );
    expect(cached).toMatchObject({ fromCache: true, readContext: secondContext });
    expect(generateSmallModelText).not.toHaveBeenCalled();

    const read = await getWalkthrough(
      { directory: '/repo', source: PR_SOURCE, readContext: secondContext },
      { getPullRequestDiff },
    );
    expect(read).toMatchObject({ walkthrough: { title: 'Change' }, readContext: secondContext });

    await generateWalkthrough(
      { directory: '/repo', source: PR_SOURCE, readContext: PR_CONTEXT },
      { getPullRequestDiff },
    );
    expect(generateSmallModelText).toHaveBeenCalledTimes(1);
  });

  it('reads a linked pull request as linked and keeps the flag out of its answer', async () => {
    const getPullRequestDiff = vi.fn(async () => ({ patch: PATCH }));
    const answer = await getWalkthrough(
      { directory: '/repo', source: { ...PR_SOURCE, linked: true }, readContext: { ...PR_CONTEXT, linked: true } },
      { getPullRequestDiff },
    );
    expect(getPullRequestDiff).toHaveBeenCalledWith('/repo', 22, { ...PR_CONTEXT, linked: true }, expect.anything());
    expect(answer.readContext).toEqual(PR_CONTEXT);
  });
});

// A fixed deadline made a three-hunk edit and a 500-hunk pull request wait the
// same, so the small case guarded nothing and the big case died just short of
// the finish line.
describe('generation timeout', () => {
  const { generationTimeoutMs } = walkthroughTesting;

  it('gives a small diff a floor rather than a proportional sliver', () => {
    expect(generationTimeoutMs(0)).toBe(120_000);
    expect(generationTimeoutMs(3)).toBe(123_000);
  });

  it('grows with the work', () => {
    expect(generationTimeoutMs(515)).toBeGreaterThan(generationTimeoutMs(138));
    expect(generationTimeoutMs(515)).toBe(635_000);
  });

  it('stays bounded so a hung connection cannot hold a job forever', () => {
    expect(generationTimeoutMs(100_000)).toBe(900_000);
  });
});

// The failure this replaced: a flat 24k ask, spent entirely on reasoning by a
// model that advertises 384k output tokens and a million of context. The ceiling
// exists because the same number is reserved out of the input allowance.
describe('output budget', () => {
  const { walkthroughOutputTokens } = walkthroughTesting;

  it('asks a roomy model for far more than the old fixed budget', () => {
    expect(walkthroughOutputTokens({ contextTokens: 1_000_000, outputTokenLimit: 384_000 })).toBe(96_000);
  });

  it('never asks for more than the model says it can emit', () => {
    expect(walkthroughOutputTokens({ contextTokens: 202_752, outputTokenLimit: 32_768 })).toBe(32_768);
  });

  it('keeps the reserve to a share of the context', () => {
    expect(walkthroughOutputTokens({ contextTokens: 200_000, outputTokenLimit: 64_000 })).toBe(50_000);
  });

  it('holds the old floor for a small or uncatalogued model', () => {
    expect(walkthroughOutputTokens({ contextTokens: 64_000, outputTokenLimit: null })).toBe(24_000);
    expect(walkthroughOutputTokens({ contextTokens: 0, outputTokenLimit: null })).toBe(24_000);
  });

  it('yields to a model whose own limit is below the floor', () => {
    expect(walkthroughOutputTokens({ contextTokens: 128_000, outputTokenLimit: 8_192 })).toBe(8_192);
  });
});

describe('generation stages', () => {
  beforeEach(() => {
    // Without this the previous suite's cache entry is a hit for the same
    // content and the model is never called.
    fs.rmSync(path.join(TEMP_DATA_DIR, 'walkthroughs'), { recursive: true, force: true });
    describeSmallModel.mockResolvedValue({
      providerID: 'anthropic',
      modelID: 'claude-haiku-4-5',
      source: 'config',
      inputCharBudget: 1_000_000,
      inputTokenCap: null,
      structuredOutput: true,
    });
    getDiff.mockImplementation(async (_dir, options) => (options?.staged ? '' : PATCH));
    generateSmallModelText.mockReset();
  });

  it('reports asking while the model runs and clears when the job ends', async () => {
    let release;
    generateSmallModelText.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ text: RESPONSE });
    }));

    const running = generateWalkthrough({ directory: '/repo', source: SOURCE });
    await waitFor(() => getGenerationStage('/repo', 'working-tree:all') === 'asking');

    release();
    await running;

    expect(getGenerationStage('/repo', 'working-tree:all')).toBeNull();
  });

  it('reports retrying only when a provider rejects the schema', async () => {
    let seen = [];
    let attempt = 0;
    generateSmallModelText.mockImplementation(async () => {
      attempt += 1;
      seen.push(getGenerationStage('/repo', 'working-tree:all'));
      if (attempt === 1) throw Object.assign(new Error('bad request'), { status: 400 });
      return { text: RESPONSE };
    });

    await generateWalkthrough({ directory: '/repo', source: SOURCE });

    expect(seen).toEqual(['asking', 'retrying']);
  });
});

// Retrying the schema on every generation means paying for a call already known
// to fail; the refusal has to be remembered.
describe('schema refusal memory', () => {
  beforeEach(() => {
    fs.rmSync(path.join(TEMP_DATA_DIR, 'walkthroughs'), { recursive: true, force: true });
    describeSmallModel.mockResolvedValue({
      providerID: 'opencode-go',
      modelID: 'deepseek-v4-flash',
      source: 'config',
      inputCharBudget: 1_000_000,
      inputTokenCap: null,
      structuredOutput: null,
    });
    getDiff.mockImplementation(async (_dir, options) => (options?.staged ? '' : PATCH));
    generateSmallModelText.mockReset();
  });

  it('stops sending a schema to a model that already rejected one', async () => {
    const sentSchema = [];
    generateSmallModelText.mockImplementation(async ({ responseSchema }) => {
      sentSchema.push(Boolean(responseSchema));
      if (responseSchema) throw Object.assign(new Error('bad request'), { status: 400 });
      return { text: RESPONSE };
    });

    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    expect(sentSchema).toEqual([true, false]);

    // A different diff, so the cache cannot answer instead.
    getDiff.mockImplementation(async (_dir, options) => (
      options?.staged ? '' : PATCH.replace('const added = true;', 'const added = false;')
    ));
    await generateWalkthrough({ directory: '/repo', source: SOURCE });

    expect(sentSchema).toEqual([true, false, false]);
  });

  it('does not take a diff the provider found too long for a refused schema', async () => {
    const sentSchema = [];
    let refuse = true;
    generateSmallModelText.mockImplementation(async ({ responseSchema }) => {
      sentSchema.push(Boolean(responseSchema));
      if (refuse) throw Object.assign(new Error('refused'), { statusCode: 413, code: 'context-too-small' });
      return { text: RESPONSE };
    });
    describeSmallModel.mockResolvedValue({
      providerID: 'opencode-go', modelID: 'glm-5', source: 'config', inputCharBudget: 1_000_000, inputTokenCap: null, structuredOutput: null,
    });

    await expect(generateWalkthrough({ directory: '/repo', source: SOURCE })).rejects.toMatchObject({ statusCode: 409, code: 'context-too-small' });
    refuse = false;
    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    expect(sentSchema).toEqual([true, true]);
  });

  it('refuses a read of a diff past the token cap before anything is sent', async () => {
    describeSmallModel.mockResolvedValue({
      providerID: 'opencode-go', modelID: 'glm-5', source: 'config', inputCharBudget: 1_000_000, inputTokenCap: 100, structuredOutput: null,
    });

    const { readiness } = await getWalkthrough({ directory: '/repo', source: SOURCE });
    expect(readiness).toMatchObject({ ready: false, reason: 'context-too-small' });
    expect(readiness.availableChars).toBeLessThan(readiness.requiredChars);
  });

  it('reports a folder trust refusal as trust-required instead of no-model', async () => {
    const refusal = Object.assign(
      new Error('OpenCode is paused for /repo/nested. Open the folder in OpenChamber and trust its configuration before trying again.'),
      { statusCode: 403, code: 'opencode_trust_required', directory: '/repo/nested' },
    );
    describeSmallModel.mockRejectedValueOnce(refusal);

    const { readiness } = await getWalkthrough({ directory: '/repo', source: SOURCE });

    expect(readiness).toMatchObject({ ready: false, reason: 'trust-required', directory: '/repo/nested' });
  });

  it('keeps other model resolution failures as no-model', async () => {
    describeSmallModel.mockRejectedValueOnce(new Error('catalog unavailable'));

    const { readiness } = await getWalkthrough({ directory: '/repo', source: SOURCE });

    expect(readiness).toMatchObject({ ready: false, reason: 'no-model' });
    expect(readiness.directory).toBeUndefined();
  });

  it('falls back to the requested directory for a cause-wrapped trust refusal without one', async () => {
    const refusal = Object.assign(new Error('paused'), { statusCode: 403, code: 'opencode_trust_required' });
    describeSmallModel.mockRejectedValueOnce(new Error('model catalog failed', { cause: refusal }));

    const { readiness } = await getWalkthrough({ directory: '/repo', source: SOURCE });

    expect(readiness).toMatchObject({ ready: false, reason: 'trust-required', directory: '/repo' });
  });

  it.each([
    ['model resolution', describeSmallModel],
    ['the model call', generateSmallModelText],
  ])('refuses generation with the folder when %s meets a trust refusal', async (_stage, refusing) => {
    const refusal = Object.assign(new Error('paused'), { statusCode: 403, code: 'opencode_trust_required', directory: '/repo/nested' });
    refusing.mockRejectedValueOnce(refusal);

    await expect(generateWalkthrough({ directory: '/repo', source: SOURCE, force: true }))
      .rejects.toMatchObject({ statusCode: 403, code: 'trust-required', directory: '/repo/nested' });
  });

  it.each([
    ['a rate limit', { reason: 'rate_limit', status: 429 }, [true]],
    ['a rejected login', { reason: 'authentication', status: 401 }, [true]],
    ['a content filter', { reason: 'content_filter', status: 400 }, [true]],
    ['a request refused with and without the schema', { reason: 'invalid_request', status: 400 }, [true, false]],
  ])('keeps the schema after %s', async (_case, failure, sentWhileFailing) => {
    const sentSchema = [];
    let failing = true;
    generateSmallModelText.mockImplementation(async ({ responseSchema }) => {
      sentSchema.push(Boolean(responseSchema));
      if (failing) throw Object.assign(new Error('refused'), { _tag: 'ProviderRequestError', ...failure });
      return { text: RESPONSE };
    });
    describeSmallModel.mockResolvedValue({
      providerID: 'opencode-go', modelID: 'kimi-k3', source: 'config', inputCharBudget: 1_000_000, inputTokenCap: null, structuredOutput: null,
    });

    await expect(generateWalkthrough({ directory: '/repo', source: SOURCE })).rejects.toMatchObject(failure);
    expect(sentSchema).toEqual(sentWhileFailing);
    failing = false;
    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    expect(sentSchema.at(-1)).toBe(true);
  });

  it('keeps the schema when the fallback answers nothing usable', async () => {
    const sentSchema = [];
    let text = '';
    generateSmallModelText.mockImplementation(async ({ responseSchema }) => {
      sentSchema.push(Boolean(responseSchema));
      if (responseSchema && !text) throw Object.assign(new Error('no JSON'), { code: 'structured-output-unsupported' });
      return { text };
    });
    describeSmallModel.mockResolvedValue({
      providerID: 'opencode-go', modelID: 'mimo-v3', source: 'config', inputCharBudget: 1_000_000, inputTokenCap: null, structuredOutput: null,
    });

    await expect(generateWalkthrough({ directory: '/repo', source: SOURCE })).rejects.toMatchObject({ code: 'structured-output-unsupported' });
    text = RESPONSE;
    await generateWalkthrough({ directory: '/repo', source: SOURCE });
    expect(sentSchema).toEqual([true, false, true]);
  });
});
