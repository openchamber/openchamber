import { z } from 'zod';
import { binding } from '../../native.js';
import { isRecord, isString } from '../shared/object-guards.js';
import { allowsTopLevelProjects } from '../source-control/project-path.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { supportsChangeRequestPatch, supportsChangeRequestRevisions } from './pull-request.js';
import { parseSource } from './sources.js';
import type * as API from '../../../contracts/lib/walkthrough/routes.js';
import type { Request, RequestHandler, Response } from '../shared/http-contracts.js';
import type { WalkthroughSource } from './contracts.js';
import type { ModelJson, ModelJsonObject } from './schema.js';
export type { PullRequestFileOptions, PullRequestOptions, WalkthroughRouteDependencies, WalkthroughRouteService } from '../../../contracts/lib/walkthrough/routes.js';

type PullRequest = Extract<WalkthroughSource, { kind: 'pr' }>;
type Refusal = { message: string; fields: { statusCode: number; code?: string } };
type Offers = { patch: boolean; revisions: boolean; topLevel: boolean };
const refusalOf = binding<(source: ModelJsonObject, offers: Offers) => Refusal | null>('walkthrough.contextRefusal');
const describeFailure = binding<(cause: unknown, fallback: string) => { status: number; body: { error: string } }>('walkthrough.error');

const identifier = z.string().trim().min(1).max(200).optional().catch(undefined);
const text = (value: ModelJson | undefined) => isString(value) ? value : undefined;
const isFields = (value: ModelJson | undefined): value is ModelJsonObject => isRecord(value);
const fieldsOf = (value: ModelJson | undefined) => isFields(value) ? value : {};
const badRequest = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

function required(value: string | undefined, message: string) {
  if (!value) throw badRequest(message);
  return value;
}

function readSource(value: ModelJson | undefined): ModelJson {
  if (!isString(value) || !value) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function route(fallback: string, run: (req: Request<ModelJson | undefined>, res: Response) => Promise<void>, detachable = false): RequestHandler<ModelJson | undefined> {
  return async (req, res) => {
    try {
      await run(req, res);
    } catch (error) {
      if (detachable && (res.writableEnded || res.destroyed)) return;
      const { status, body } = describeFailure(error, fallback);
      if (status >= 500) console.error(`${fallback}:`, error);
      res.status(status).json(body);
    }
  };
}

export const registerWalkthroughRoutes: typeof API.registerWalkthroughRoutes = (app, { getWalkthroughService, validateReadContext }) => {
  async function contextFor(value: ModelJson | PullRequest | undefined, input: ModelJsonObject, directory: string) {
    const source = fieldsOf(value);
    if (source.kind !== 'pr') return undefined;
    if (!validateReadContext) {
      throw Object.assign(new Error('Bound source control reads are unavailable'), { statusCode: 501, code: 'SOURCE_CONTROL_BINDING_UNAVAILABLE' });
    }
    const { repositoryId, provider, instance, accountId, bindingRevision, primaryRemote } = input;
    const context = await validateReadContext({
      directory, repositoryId, provider, instance, accountId, bindingRevision: Number(bindingRevision), primaryRemote,
    });
    const refusal = refusalOf(source, {
      patch: supportsChangeRequestPatch(context.provider),
      revisions: supportsChangeRequestRevisions(context.provider),
      topLevel: allowsTopLevelProjects(sourceControlProviderDescriptors.get(context.provider)),
    });
    if (refusal) throw Object.assign(new Error(refusal.message), refusal.fields);
    return source.linked === true ? { ...context, linked: true } : context;
  }

  function pullRequestOf(req: Request<ModelJson | undefined>) {
    const query = new URL(req.originalUrl, 'http://localhost').searchParams;
    const directory = required(query.get('directory')?.trim(), 'directory parameter is required');
    const source = parseSource(readSource(query.get('source')));
    if (source.kind !== 'pr') throw badRequest('A pull request source is required');
    return { query, directory, source, options: { sourceRepo: source.sourceRepo ?? null, revision: source.revision } };
  }

  app.get('/api/walkthrough', route('Failed to load walkthrough', async ({ query }, res) => {
    const directory = required(text(query.directory), 'directory parameter is required');
    const source = readSource(query.source);
    const readContext = await contextFor(source, query, directory);
    const { getWalkthrough, getPullRequestDiff, readWalkthroughInstructions } = await getWalkthroughService();
    res.json(await getWalkthrough({
      directory: readContext?.directory ?? directory, source, model: text(query.model),
      providerID: identifier.parse(query.providerID), modelID: identifier.parse(query.modelID),
      language: text(query.language), readContext,
    }, { getPullRequestDiff, readWalkthroughInstructions }));
  }));

  app.get('/api/walkthrough/pr-diff', route('Failed to load pull request diff', async (req, res) => {
    const { query, directory, source, options } = pullRequestOf(req);
    const readContext = await contextFor(source, Object.fromEntries(query), directory);
    const { getPullRequestDiff } = await getWalkthroughService();
    const { patch } = await getPullRequestDiff(readContext?.directory ?? directory, source.number, readContext, { allowEmpty: true, ...options });
    res.type('text/plain').send(patch);
  }));

  app.get('/api/walkthrough/pr-file', route('Failed to load pull request file', async (req, res) => {
    const { query, directory, source, options } = pullRequestOf(req);
    const path = required(query.get('path')?.trim(), 'path parameter is required');
    const readContext = await contextFor(source, Object.fromEntries(query), directory);
    const { getPullRequestFileContents } = await getWalkthroughService();
    res.json(await getPullRequestFileContents(readContext?.directory ?? directory, source.number, readContext, {
      path, previousPath: query.get('previousPath')?.trim() || undefined, status: query.get('status') ?? 'M',
      ...options, binary: query.get('binary') === 'true',
    }));
  }));

  app.post('/api/walkthrough/generate', route('Failed to generate walkthrough', async (req, res) => {
    const body = fieldsOf(req.body);
    const { source, model, language } = body;
    const directory = required(text(body.directory), 'directory is required');
    const readContext = await contextFor(source, body, directory);
    const { generateWalkthrough, getPullRequestDiff, readWalkthroughInstructions } = await getWalkthroughService();
    const result = await generateWalkthrough({
      directory: readContext?.directory ?? directory, source, force: body.force === true, model: text(model),
      providerID: identifier.parse(body.providerID), modelID: identifier.parse(body.modelID), language: text(language), readContext,
    }, { getPullRequestDiff, readWalkthroughInstructions });
    if (!res.writableEnded && !res.destroyed) res.json(result);
  }, true));

  app.get('/api/walkthrough/progress', route('Failed to read walkthrough progress', async ({ query }, res) => {
    const directory = required(text(query.directory), 'directory parameter is required');
    const source = readSource(query.source);
    const readContext = await contextFor(source, query, directory);
    const { getGenerationStage, getRepositoryRootFor } = await getWalkthroughService();
    const { repoRoot, sourceKey } = await getRepositoryRootFor(readContext?.directory ?? directory, source, readContext);
    const stage = getGenerationStage(repoRoot, sourceKey, readContext);
    res.json(readContext ? { stage, readContext } : { stage });
  }));

  app.post('/api/walkthrough/cancel', route('Failed to cancel walkthrough generation', async (req, res) => {
    const body = fieldsOf(req.body);
    const directory = required(text(body.directory), 'directory is required');
    const readContext = await contextFor(body.source, body, directory);
    const { cancelWalkthroughGeneration } = await getWalkthroughService();
    res.json(await cancelWalkthroughGeneration({ directory: readContext?.directory ?? directory, source: body.source, readContext }));
  }));
};
