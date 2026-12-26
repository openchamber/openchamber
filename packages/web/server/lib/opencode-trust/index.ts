import fs from 'fs';
import os from 'os';
import path from 'path';

import { z } from 'zod';

import { DIRECTORY_UNREACHABLE, directoryReachability, directoryUnreachableError } from '../directory-reachability/index.js';
import { assessOpenCodeConfig } from './assessment.js';
import { createMcpWriteTrust } from './mcp-writes.js';
import { createOpenCodeTrustStore, hasMessage } from './store.js';
import type { ConfigAssessment, McpEntryUpdate, OpenCodeTrustAssessment, OpenCodeTrustAnswer, OpenCodeTrustRefusal, OpenCodeTrustRequest, OpenCodeTrustRouteRequest, ReadTrustBody, TrustEvaluation, TrustOptions } from './contracts.js';

export type { OpenCodeTrust, OpenCodeTrustItemKind, OpenCodeTrustItem, OpenCodeTrustAssessment, OpenCodeTrustRefusal, OpenCodeTrustAnswer, OpenCodeTrustJsonBody, OpenCodeTrustRequest, OpenCodeTrustRouteRequest } from './contracts.js';

export const OPENCODE_TRUST_REQUIRED = 'opencode_trust_required';
export const OPENCODE_TRUST_ROUTE = '/api/opencode/trust';

const TRUST_REQUIRED_ERROR = 'OpenCode is paused for this folder until you trust the plugins and commands in its configuration';

const ASSESSMENT_CACHE_MS = 2000;
const ASSESSMENT_CACHE_LIMIT = 200;
const SEED_PROJECT_TIMEOUT_MS = 2000;

const GLOBAL_READS = [
  /^\/api\/session$/,
  /^\/api\/session\/active$/,
  /^\/api\/experimental\/session\/stats$/,
  /^\/api\/session\/[^/]+$/,
  /^\/api\/session\/[^/]+\/message(?:\/[^/]+)?$/,
  /^\/api\/(?:global\/)?event$/,
  /^\/api\/credential(?:\/|$)/,
];
const GLOBAL_MUTATIONS = [
  { method: 'DELETE', pattern: /^\/api\/session\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/session\/[^/]+\/view$/ },
  { method: 'DELETE', pattern: /^\/api\/debug\/location$/ },
];
const SESSION_MOVE = /^\/api\/session\/([^/]+)\/move$/;
const SESSION_CREATE = /^\/api\/session\/?$/;
const MCP_CONNECT = /^\/api\/experimental\/mcp\/([^/]+)\/connect\/?$/i;
const MOVE_BODY_ERROR = 'A session move needs a JSON body naming its directory';
const CREATE_BODY_INVALID_ERROR = 'Session create body is not valid JSON';
const CREATE_BODY_TOO_LARGE_ERROR = 'Session create body is too large';
const moveBodySchema = z.object({ directory: z.string() });

const SESSION_SCOPED = /^\/api\/(?:experimental\/)?session\/([^/]+)\/.+$/;
const LOCATION_SCOPED_FORM_OWNER = 'global';

const trustQuerySchema = z.object({ directory: z.string().trim().min(1) });
const activationQuerySchema = z.object({ activation: z.literal('true') });
const trustAnswerSchema = z.object({ directory: z.string().trim().min(1), fingerprint: z.string().nullable() });
const PERCENT_ESCAPE = /%[0-9a-fA-F]{2}/;

export const isGlobalRead = (method: string, pathname: string) => (
  (method === 'GET' || method === 'HEAD') && GLOBAL_READS.some((pattern) => pattern.test(pathname))
);

const isGlobalRoute = (method: string, pathname: string) => (
  isGlobalRead(method, pathname)
    || GLOBAL_MUTATIONS.some((route) => route.method === method && route.pattern.test(pathname))
);

const directoriesNamedBy = (url: URL, headers: Record<string, string | undefined>) => {
  const directories = [...url.searchParams.getAll('directory'), ...url.searchParams.getAll('location[directory]')];
  const header = headers['x-opencode-directory'];
  if (header) {
    let directory = header;
    if (headers['x-opencode-directory-encoding'] === 'uri' || PERCENT_ESCAPE.test(header)) {
      try {
        directory = decodeURIComponent(header);
      } catch {
        directory = header;
      }
    }
    directories.push(directory);
  }
  return directories;
};

const bodyOrNothing = async (readBody: ReadTrustBody | undefined) => {
  try {
    return await readBody?.();
  } catch {
    return undefined;
  }
};

const decodedParameter = (value: string | undefined) => {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const createBodySchema = z.object({
  parentID: z.unknown().optional(),
  location: z.object({ directory: z.string() }).partial().optional(),
});
const tooLargeBodyErrorSchema = z.object({ status: z.literal(413) });

const readCreateLocation = async (readBody: ReadTrustBody | undefined): Promise<
  { refusal: OpenCodeTrustAnswer; directory?: never } | { refusal?: never; directory: string | null }
> => {
  if (!readBody) {
    return { refusal: { status: 400, body: { error: CREATE_BODY_INVALID_ERROR } } };
  }
  let body: OpenCodeTrustRouteRequest['body'];
  try {
    body = await readBody();
  } catch (error) {
    const tooLarge = tooLargeBodyErrorSchema.safeParse(error).success;
    return { refusal: { status: tooLarge ? 413 : 400, body: { error: tooLarge ? CREATE_BODY_TOO_LARGE_ERROR : CREATE_BODY_INVALID_ERROR } } };
  }
  const parsed = createBodySchema.safeParse(body);
  if (!parsed.success || parsed.data.parentID !== undefined) return { directory: null };
  const directory = parsed.data.location?.directory;
  return { directory: directory ? directory : null };
};

export const sessionMoveOf = (method: string, pathname: string) => {
  if (String(method || '').toUpperCase() !== 'POST') return null;
  return decodedParameter(SESSION_MOVE.exec(pathname)?.[1]);
};

const connectedMcpServerOf = (method: string, pathname: string) => (
  method === 'POST' ? decodedParameter(MCP_CONNECT.exec(pathname)?.[1]) : null
);

export const readMoveDestination = async (readBody: ReadTrustBody | undefined, sessionDirectory: string | null, homeDirectory = os.homedir()): Promise<
  { refusal: OpenCodeTrustAnswer; destination?: never } | { refusal?: never; destination: string | null }
> => {
  const parsed = moveBodySchema.safeParse(await bodyOrNothing(readBody));
  if (!parsed.success) return { refusal: { status: 400, body: { error: MOVE_BODY_ERROR } } };
  const value = parsed.data.directory.trim();
  const expanded = value === '~'
    ? homeDirectory
    : value.startsWith('~/') ? path.join(homeDirectory, value.slice(2)) : value;
  if (sessionDirectory) return { destination: path.resolve(sessionDirectory, expanded) };
  return { destination: path.isAbsolute(expanded) ? expanded : null };
};

const lowercaseKeys = (headers: OpenCodeTrustRequest['headers']) => Object.fromEntries(
  Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), Array.isArray(value) ? value[0] : value]),
);

const publicAssessment = (assessment: Pick<ConfigAssessment, 'directory' | 'fingerprint' | 'items'>, trusted: boolean): OpenCodeTrustAssessment => ({
  directory: assessment.directory,
  trusted,
  fingerprint: assessment.fingerprint,
  items: assessment.items.map(({ kind, source, name, detail }) => ({ kind, source, name, detail })),
});

const trustRequired = ({ directory, activation }: { directory: string; activation: boolean }) => {
  const body: OpenCodeTrustRefusal = { error: TRUST_REQUIRED_ERROR, code: OPENCODE_TRUST_REQUIRED, directory };
  if (activation) body.activation = true;
  return { status: 403, body };
};

export const createOpenCodeTrust = ({
  storePath,
  listKnownDirectories = null,
  ownFolderRoots = [],
  homeDirectory = os.homedir(),
  fsPromises = fs.promises,
  now = Date.now,
  checkDirectory = directoryReachability.check,
}: TrustOptions) => {
  const store = createOpenCodeTrustStore({ filePath: storePath, fsPromises });
  interface CacheEntry {
    at: number;
    result: Promise<TrustEvaluation>;
    trusted: boolean | null;
    resolved: string | null;
  }
  const cache = new Map<string, CacheEntry>();

  const isOwnFolder = async (assessment: ConfigAssessment) => {
    if (assessment.repositoryKey !== assessment.directory) return false;
    for (const root of ownFolderRoots) {
      const real = await fsPromises.realpath(path.resolve(root)).catch(() => path.resolve(root));
      const relative = path.relative(real, assessment.directory);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) return true;
    }
    return false;
  };

  let seeding: Promise<void> | null = null;
  const assessWithin = (directory: string) => Promise.race([
    checkDirectory(directory).then((reachability) => (
      reachability === 'unreachable' ? null : assessOpenCodeConfig(directory, { fsPromises, homeDirectory })
    )).catch(() => null),
    new Promise<null>((resolve) => { setTimeout(resolve, SEED_PROJECT_TIMEOUT_MS, null).unref?.(); }),
  ]);
  const seedKnown = async () => {
    if (!listKnownDirectories || await store.isSeeded()) return;
    const assessments = await Promise.all((await listKnownDirectories()).map(assessWithin));
    await store.seed(assessments.flatMap((assessment): [string, string][] => (
      assessment?.activation.fingerprint ? [[assessment.repositoryKey, assessment.activation.fingerprint]] : []
    )));
  };
  const ensureSeeded = () => {
    seeding ??= seedKnown().catch((error) => {
      console.warn('[opencode-trust] Could not trust the existing projects:', hasMessage(error) ? error.message ?? error : error);
    });
    return seeding;
  };

  const adoptRecordedApproval = async (repositoryKey: string, fingerprint: string, recorded: string | null) => {
    if (recorded === null || !await store.has(repositoryKey, recorded)) return false;
    await store.add(repositoryKey, fingerprint).catch((error) => {
      console.warn('[opencode-trust] Could not renew an earlier approval:', hasMessage(error) ? error.message ?? error : error);
    });
    return true;
  };

  const evaluateNow = async (directory: string) => {
    await ensureSeeded();
    if (await checkDirectory(directory) === 'unreachable') throw directoryUnreachableError(directory);
    const assessment = await assessOpenCodeConfig(directory, { fsPromises, homeDirectory });
    const { repositoryKey, fingerprint, activation } = assessment;
    const activationTrusted = activation.fingerprint === null
      || await isOwnFolder(assessment)
      || await store.has(repositoryKey, activation.fingerprint)
      || await adoptRecordedApproval(repositoryKey, activation.fingerprint, activation.recordedFingerprint);
    const trusted = activationTrusted || fingerprint === null || await store.has(repositoryKey, fingerprint);
    return { assessment, trusted, activationTrusted };
  };

  const mcpWrites = createMcpWriteTrust({ evaluate: evaluateNow, store, fsPromises });
  const evaluate = async (directory: string) => {
    await mcpWrites.recorded();
    return evaluateNow(directory);
  };

  let followsLocations = false;

  const isFresh = (entry: CacheEntry) => (
    (followsLocations && entry.trusted === true) || now() - entry.at < ASSESSMENT_CACHE_MS
  );

  const assess = (directory: string, { fresh = false } = {}) => {
    const cached = cache.get(directory);
    if (!fresh && cached && isFresh(cached)) return cached.result;
    const result = evaluate(directory);
    const entry: CacheEntry = { at: now(), result, trusted: null, resolved: null };
    cache.delete(directory);
    cache.set(directory, entry);
    if (cache.size > ASSESSMENT_CACHE_LIMIT) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    result.then((answer) => {
      entry.trusted = answer.trusted;
      entry.resolved = answer.assessment.resolvedDirectory;
    }, () => cache.delete(directory));
    return result;
  };

  const forget = async (directory: string) => {
    const resolved = await checkDirectory(directory) === 'unreachable'
      ? directory
      : await fsPromises.realpath(directory).catch(() => directory);
    for (const [key, entry] of cache) {
      if ([key, entry.resolved].some((name) => name === directory || name === resolved)) cache.delete(key);
    }
  };

  const followLocations = (following: boolean) => {
    if (following) cache.clear();
    followsLocations = following;
  };

  const reviewActivation = async (directory: string, server: string) => {
    const evaluation = await evaluate(directory);
    if (!evaluation.assessment.disabledMcp.has(server)) return null;
    return { directory: evaluation.assessment.directory, approved: await mcpWrites.coversServer(evaluation, server) };
  };

  const firstUntrusted = async (directories: string[], connectedServer: string | null = null) => {
    for (const directory of new Set(directories)) {
      const activation = connectedServer === null ? null : await reviewActivation(directory, connectedServer);
      if (activation) {
        if (!activation.approved) return { directory: activation.directory, activation: true };
        continue;
      }
      const { assessment, trusted } = await assess(directory);
      if (!trusted) return { directory: assessment.directory, activation: false };
    }
    return null;
  };

  const isTrusted = async (directory: string) => (await assess(directory)).trusted;

  const review = async (directory: string, activation: boolean) => {
    if (!activation) return { ...await assess(directory, { fresh: true }), opening: null };
    const { assessment, activationTrusted } = await evaluate(directory);
    return { assessment: { ...assessment, ...assessment.activation }, trusted: activationTrusted, opening: assessment.fingerprint };
  };

  const trust = async (directory: string, fingerprint: string | null, activation = false) => {
    const { assessment, trusted, opening } = await review(directory, activation);
    if (assessment.fingerprint !== fingerprint) {
      return { ok: false, assessment: publicAssessment(assessment, trusted) };
    }
    if (!trusted && assessment.fingerprint !== null) {
      if (opening !== null) await store.add(assessment.repositoryKey, opening);
      await store.add(assessment.repositoryKey, assessment.fingerprint);
    }
    cache.delete(directory);
    return { ok: true, assessment: publicAssessment(assessment, true) };
  };

  const refusalFor = async ({ method, path: requestPath, headers, resolveSessionDirectory, readBody }: OpenCodeTrustRequest): Promise<OpenCodeTrustAnswer | null> => {
    const url = new URL(requestPath, 'http://opencode.invalid');
    const normalizedMethod = String(method || 'GET').toUpperCase();
    if (isGlobalRoute(normalizedMethod, url.pathname)) return null;
    const directories = directoriesNamedBy(url, lowercaseKeys(headers));
    const sessionID = SESSION_SCOPED.exec(url.pathname)?.[1];
    const isMove = sessionMoveOf(normalizedMethod, url.pathname) !== null;
    const isCreate = normalizedMethod === 'POST' && SESSION_CREATE.test(url.pathname);
    let sessionDirectory: string | null = null;
    if (sessionID && sessionID !== LOCATION_SCOPED_FORM_OWNER && resolveSessionDirectory) {
      try {
        sessionDirectory = await resolveSessionDirectory(decodeURIComponent(sessionID), { fresh: isMove });
      } catch {
        return { status: 503, body: { error: 'Could not check whether this session\'s folder is trusted' } };
      }
      if (sessionDirectory) directories.push(sessionDirectory);
    }
    if (isMove) {
      const { refusal, destination } = await readMoveDestination(readBody, sessionDirectory, homeDirectory);
      if (refusal) return refusal;
      if (destination) directories.unshift(destination);
    }
    if (isCreate) {
      const { refusal, directory } = await readCreateLocation(readBody);
      if (refusal) return refusal;
      if (directory) directories.unshift(directory);
    }
    if (directories.length === 0) return null;
    for (const directory of new Set(directories)) {
      if (await checkDirectory(directory) === 'unreachable') {
        return { status: 503, body: { error: directoryUnreachableError(directory).message, code: DIRECTORY_UNREACHABLE, directory } };
      }
    }
    const untrusted = await firstUntrusted(directories, connectedMcpServerOf(normalizedMethod, url.pathname));
    if (!untrusted) return null;
    return trustRequired(untrusted);
  };

  const refusalForMcpUpdate = async (directory: string, server: string, updates: McpEntryUpdate, writtenDirectory = directory) => {
    const refused = await mcpWrites.refusedMcpUpdate(directory, server, updates, writtenDirectory);
    return refused === null ? null : trustRequired({ directory: refused, activation: true });
  };

  const handleRoute = async ({ method, query, body }: OpenCodeTrustRouteRequest): Promise<OpenCodeTrustAnswer> => {
    const normalizedMethod = String(method || 'GET').toUpperCase();
    const activation = activationQuerySchema.safeParse(query).success;
    if (normalizedMethod === 'GET') {
      const parsed = trustQuerySchema.safeParse(query);
      if (!parsed.success) return { status: 400, body: { error: 'directory is required' } };
      const { assessment, trusted } = await review(parsed.data.directory, activation);
      return { status: 200, body: publicAssessment(assessment, trusted) };
    }
    if (normalizedMethod === 'POST') {
      const parsed = trustAnswerSchema.safeParse(body);
      if (!parsed.success) return { status: 400, body: { error: 'directory and fingerprint are required' } };
      const result = await trust(parsed.data.directory, parsed.data.fingerprint, activation);
      return result.ok
        ? { status: 200, body: result.assessment }
        : { status: 409, body: { error: 'The configuration changed since it was shown', ...result.assessment } };
    }
    return { status: 405, body: { error: 'Method not allowed' } };
  };

  return { assess, isTrusted, firstUntrusted, trust, refusalFor, refusalForMcpUpdate, trackMcpWrite: mcpWrites.trackMcpWrite, handleRoute, forget, followLocations };
};
