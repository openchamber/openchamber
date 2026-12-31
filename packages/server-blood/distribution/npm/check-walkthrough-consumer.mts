import type { WalkthroughSource, ReadContext } from '@openchamber/web/server/lib/walkthrough/contracts.js';
import { buildDigest, type DiffSection, type DigestFile } from '@openchamber/web/server/lib/walkthrough/digest.js';
import { isGeneratedArtifact } from '@openchamber/web/server/lib/walkthrough/generated.js';
import { indexHunks, listHunkIds, parseDiffFiles, type DiffFile, type DiffHunk } from '@openchamber/web/server/lib/walkthrough/hunks.js';
import {
  __testing, cancelWalkthroughGeneration, generateWalkthrough, getGenerationStage, getRepositoryRootFor, getWalkthrough, isGenerating,
  type WalkthroughDependencies, type WalkthroughInput,
} from '@openchamber/web/server/lib/walkthrough/index.js';
import { languageName, resolveLanguage, type Language } from '@openchamber/web/server/lib/walkthrough/languages.js';
import { readWalkthroughModelOverride, readWalkthroughModelVariant } from '@openchamber/web/server/lib/walkthrough/model-settings.js';
import { buildPrompt, JSON_RESPONSE_INSTRUCTION } from '@openchamber/web/server/lib/walkthrough/prompt.js';
import {
  getPullRequestDiff, getPullRequestFileContents, supportsChangeRequestPatch, supportsChangeRequestRevisions,
  type ChangeRequestFileInput, type ChangeRequestReadInput, type PullRequestFileReadOptions, type PullRequestReadOptions,
} from '@openchamber/web/server/lib/walkthrough/pull-request.js';
import {
  registerWalkthroughRoutes, type PullRequestFileOptions, type PullRequestOptions, type WalkthroughRouteDependencies, type WalkthroughRouteService,
} from '@openchamber/web/server/lib/walkthrough/routes.js';
import {
  MAX_CHAPTERS, normalizeWalkthrough, OBSERVATION_KINDS, parseModelJson, PROMPT_VERSION, responseSchema,
  type ModelJson, type ModelJsonObject, type Walkthrough, type WalkthroughChapter, type WalkthroughStop,
} from '@openchamber/web/server/lib/walkthrough/schema.js';
import { loadSourceSections, parseSource, sourceKey, WalkthroughSourceError, type SourceRequest } from '@openchamber/web/server/lib/walkthrough/sources.js';
import {
  buildCacheKey, canonicalReadContext, pruneMissingRepositories, readCachedWalkthrough, readPointer, writeCachedWalkthrough, writePointer,
} from '@openchamber/web/server/lib/walkthrough/store.js';

type Same<Left, Right> = (<Value>() => Value extends Left ? 1 : 2) extends (<Value>() => Value extends Right ? 1 : 2) ? true : false;
export const exact: [
  Same<Parameters<typeof sourceKey>[0], WalkthroughSource>,
  Same<ReturnType<typeof parseSource>, WalkthroughSource>,
  Same<Parameters<typeof parseSource>[0], SourceRequest['source']>,
  Same<ReturnType<typeof listHunkIds>, string[]>,
  Same<WalkthroughStop['observations'][number]['kind'], (typeof OBSERVATION_KINDS)[number]>,
  Same<WalkthroughChapter['stops'], WalkthroughStop[]>,
  Same<Walkthrough['routine'], { path: string; note: string }[]>,
  Same<typeof PROMPT_VERSION, 10>,
  Same<typeof MAX_CHAPTERS, 6>,
  Same<ReturnType<typeof getGenerationStage>, 'collecting' | 'asking' | 'retrying' | 'assembling' | null>,
  Same<ReturnType<typeof languageName>, string>,
  Same<PullRequestReadOptions['sourceRepo'], ChangeRequestReadInput['sourceRepo'] | undefined>,
] = [true, true, true, true, true, true, true, true, true, true, true, true];

export async function review(input: WalkthroughInput, deps: WalkthroughDependencies, context: ReadContext) {
  const loaded = await getWalkthrough({ ...input, readContext: context }, deps);
  if (loaded.walkthrough) {
    const stale: boolean = loaded.isStale;
    const chapters: ModelJson[] = loaded.walkthrough.chapters;
    return { stale, chapters, hunks: loaded.hunks.map(hunk => hunk.legacyPath ?? hunk.fileKey) };
  }
  const generated = await generateWalkthrough({ ...input, force: true }, deps);
  const { repoRoot, sourceKey: key, readContext } = await getRepositoryRootFor(input.directory, input.source, context);
  const { cancelled } = await cancelWalkthroughGeneration(input);
  return { cached: generated.fromCache satisfies boolean, running: isGenerating(repoRoot, key, context), cancelled, readContext,
    tokens: __testing.walkthroughOutputTokens({ contextTokens: 1, outputTokenLimit: null }) + __testing.generationTimeoutMs(1) };
}

export async function compose(directory: string, language: Language, context: ReadContext) {
  const source = parseSource({ kind: 'working-tree' });
  const { sections } = await loadSourceSections(directory, source, { readContext: context });
  const built = buildDigest([...sections, { scope: 'staged', patch: '' } satisfies DiffSection]);
  const files: DigestFile[] = built.files.filter(file => !isGeneratedArtifact(file.path));
  const hunks: Map<string, DiffHunk & Pick<DiffFile, 'path' | 'status'>> = indexHunks(parseDiffFiles(undefined).files);
  const { system, prompt } = buildPrompt({ ...built, source, language, instructions: JSON_RESPONSE_INSTRUCTION });
  const raw: ModelJson = parseModelJson(prompt);
  const walkthrough = normalizeWalkthrough(raw, built.idByAlias, built.digest.files);
  const cacheKey = buildCacheKey({ repoRoot: directory, sourceKey: sourceKey(source), providerID: null, modelID: 1, files });
  const pointer: (ModelJsonObject & { cacheKey: string }) | null = readPointer(directory, cacheKey, context);
  const linked = canonicalReadContext(context);
  // @ts-expect-error the linked flag never reaches the cache
  linked.linked = true;
  return { system, hunks, walkthrough, pointer, version: readCachedWalkthrough(cacheKey)?.walkthroughVersion satisfies 1 | undefined,
    written: writeCachedWalkthrough(cacheKey, { walkthrough }) && writePointer(directory, cacheKey, { repoRoot: directory, cacheKey }),
    removed: await pruneMissingRepositories(), kinds: responseSchema.properties.chapters.items.properties.icon.enum[0] satisfies 'bug',
    model: [readWalkthroughModelOverride(), readWalkthroughModelVariant()], fallback: resolveLanguage(null).fallback };
}

export async function pull(dependencies: WalkthroughRouteDependencies, app: Parameters<typeof registerWalkthroughRoutes>[0], number: number) {
  registerWalkthroughRoutes(app, dependencies);
  const service: WalkthroughRouteService = await dependencies.getWalkthroughService();
  const options: PullRequestOptions = { sourceRepo: null };
  const fileOptions: PullRequestFileOptions = { sourceRepo: null, path: 'a', status: 'M', binary: false };
  const read: PullRequestFileReadOptions = { path: 'a', status: 'M', readChangeRequestFile: async (input: ChangeRequestFileInput) => input.path };
  const direct = await getPullRequestDiff('', number, undefined, { readChangeRequestPatch: async () => ({ patch: '' }) });
  return [direct.patch, await getPullRequestFileContents('', number, undefined, read), await service.getPullRequestDiff('', number, undefined, options),
    await service.getPullRequestFileContents('', number, undefined, fileOptions), supportsChangeRequestPatch('github'), supportsChangeRequestRevisions('github')];
}

export const refusal = new WalkthroughSourceError('message', 409, 'code').statusCode satisfies number;
// @ts-expect-error an unknown scope is refused
sourceKey({ kind: 'working-tree', scope: 'other' });
// @ts-expect-error Klingon is not a supported language
languageName('tlh');
// @ts-expect-error observations have a closed set of kinds
export const kind: WalkthroughStop['observations'][number]['kind'] = 'bug';
