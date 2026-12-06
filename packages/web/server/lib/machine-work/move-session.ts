import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { runGitCommand } from '../git/service.js';
import { nodeKeyOf } from '../nodes/paths.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { IntakeError, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from './intake.js';
import { answerCode, answerError, callNodeJson, type RequestNode } from './node-call.js';
import { originOf } from './send-project.js';

const IMPORT_TIMEOUT_MS = 5 * 60_000;
const PREPARE_TIMEOUT_MS = 10 * 60_000;

export interface MovedTo {
  nodeId: string;
  machine: string;
  sessionId: string;
  directory: string;
  key: string;
  at: number;
}

const exportedSchema = z.object({
  info: z.object({ id: z.string(), parentID: z.string().optional(), location: z.object({ directory: z.string() }).catchall(z.json()).optional(), metadata: z.record(z.string(), z.json()).optional() }).catchall(z.json()),
  messages: z.array(z.record(z.string(), z.json())),
});
const exportAnswerSchema = z.object({ data: exportedSchema });
const fileUriSourceSchema = z.object({ source: z.object({ type: z.literal('uri'), uri: z.string() }) });
const ownMetadataSchema = z.object({ openchamber: z.record(z.string(), z.json()) }).catchall(z.json());
const openWorkSchema = z.object({ openchamber: z.object({ work: z.object({ state: z.literal('open') }) }) });

type MovedPointer = { movedTo: MovedTo & { sourceSessionId: string }; work?: { state: 'done'; doneAt: number } };

const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
let lastTimestamp = 0;
let counter = 0;

export const newSessionId = (timestamp = Date.now()) => {
  if (timestamp !== lastTimestamp) {
    lastTimestamp = timestamp;
    counter = 0;
  }
  counter++;
  const value = ~(BigInt(timestamp) * 0x1000n + BigInt(counter));
  const time = Array.from({ length: 6 }, (_, index) => Number((value >> BigInt(40 - 8 * index)) & 0xffn).toString(16).padStart(2, '0')).join('');
  const random = Array.from(crypto.randomBytes(14), (byte) => ID_CHARS[byte % 62]).join('');
  return `ses_${time}${random}`;
};

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

const isJsonObject = (value: Json | undefined): value is { [key: string]: Json } => typeof value === 'object' && value !== null && !Array.isArray(value);
const isJsonText = (value: Json): value is string => typeof value === 'string';

const rewritePrefix = (value: string, moves: readonly [string, string][]) => {
  for (const [from, to] of moves) {
    if (value === from) return to;
    if (value.startsWith(`${from}/`)) return `${to}${value.slice(from.length)}`;
  }
  return value;
};

export const rewriteSessionPaths = (value: Json, moves: readonly [string, string][]): Json => {
  const sorted = [...moves].sort((left, right) => right[0].length - left[0].length);
  const walk = (node: Json): Json => {
    if (isJsonText(node)) {
      if (node.startsWith('file://')) {
        const local = decodeURIComponent(node.slice('file://'.length));
        const moved = rewritePrefix(local, sorted);
        return moved === local ? node : `file://${encodeURI(moved)}`;
      }
      return rewritePrefix(node, sorted);
    }
    if (Array.isArray(node)) return node.map(walk);
    if (isJsonObject(node)) return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, walk(child)]));
    return node;
  };
  const parsed: Json = JSON.parse(JSON.stringify(value) ?? 'null');
  return walk(parsed);
};

export const inlineOutsideSources = (messages: Record<string, Json>[], insideRoots: readonly string[]) => messages.map((message) => {
  const files = message.files;
  if (!Array.isArray(files)) return message;
  return {
    ...message,
    files: files.map((file) => {
      const uri = fileUriSourceSchema.safeParse(file).data?.source.uri;
      if (!uri?.startsWith('file://') || !isJsonObject(file)) return file;
      const local = decodeURIComponent(uri.slice('file://'.length));
      return insideRoots.some((root) => local === root || local.startsWith(`${root}/`)) ? file : { ...file, source: { type: 'inline' } };
    }),
  };
});

const git = async (directory: string, args: string[]) => {
  const result = await runGitCommand(directory, args);
  return result.success ? result.stdout : null;
};

const gitOrFail = async (directory: string, args: string[], what: string) => {
  const result = await runGitCommand(directory, args);
  if (!result.success) throw new IntakeError('git_failed', `${what} could not be read: ${result.stderr.trim() || result.message || 'git failed'}`, 409);
  return result.stdout;
};

export const readCheckoutState = async (directory: string) => {
  const top = (await git(directory, ['rev-parse', '--show-toplevel']))?.trim();
  if (!top) throw new IntakeError('not_a_repository', 'The session does not run in a git checkout', 400);
  const commonDir = (await git(top, ['rev-parse', '--path-format=absolute', '--git-common-dir']))?.trim() ?? null;
  const projectRoot = commonDir && path.basename(commonDir) === '.git' ? path.dirname(commonDir) : top;
  const branch = (await git(top, ['symbolic-ref', '--short', '-q', 'HEAD']))?.trim() || null;
  const commit = (await git(top, ['rev-parse', 'HEAD']))?.trim();
  if (!commit) throw new IntakeError('no_commit', 'The checkout has no commit yet', 400);
  const onRemote = ((await git(top, ['branch', '-r', '--contains', commit])) ?? '').trim().length > 0;
  const patch = await gitOrFail(top, ['diff', '--binary', 'HEAD'], 'The uncommitted changes');
  const untrackedPaths = (await gitOrFail(top, ['ls-files', '--others', '--exclude-standard', '-z'], 'The new files')).split('\0').filter(Boolean);
  let total = Buffer.byteLength(patch);
  const untracked = [];
  for (const relative of untrackedPaths) {
    const stats = await fs.lstat(path.join(top, relative)).catch(() => null);
    if (!stats?.isFile()) continue;
    if (stats.size > MAX_CARRIED_FILE_BYTES) throw new IntakeError('file_too_large', `${relative} is new and larger than 1 MB; commit it or remove it first`, 413);
    total += stats.size;
    untracked.push({ path: relative, content: (await fs.readFile(path.join(top, relative))).toString('base64'), mode: stats.mode & 0o777 });
  }
  if (total > MAX_CARRIED_TOTAL_BYTES) throw new IntakeError('files_too_large', 'The uncommitted changes add up to more than 8 MB; commit them first', 413);
  return { checkout: top, projectRoot, branch, commit, onRemote, patch, untracked };
};

export interface MoveSessionDependencies {
  requestNode: RequestNode;
  exportSession: (sessionId: string) => Promise<JsonValue>;
  sessionBusy: (sessionId: string) => boolean;
  writeMetadata: (sessionId: string, patch: { openchamber: MovedPointer }) => Promise<void>;
  movedSessions: { mark: (sessionId: string, movedTo: MovedTo) => Promise<void>; get: (sessionId: string) => MovedTo | null; startMove: (sessionId: string) => boolean; endMove: (sessionId: string) => void };
  hub: () => Promise<{ serverId: string | null; label: string }>;
  now?: () => number;
}

export function createSessionMover({ requestNode, exportSession, sessionBusy, writeMetadata, movedSessions, hub, now = Date.now }: MoveSessionDependencies) {
  const ok = async (nodeId: string, method: string, route: string, body?: JsonValue, options?: { timeoutMs: number; requireSecureRoute?: boolean }) => {
    const answer = await callNodeJson(requestNode, nodeId, method, route, body, options);
    if (answer.status < 200 || answer.status >= 300) {
      throw new IntakeError(answerCode(answer), answerError(answer), 409);
    }
    return answer.body;
  };

  const loadSession = async (sessionId: string) => {
    if (movedSessions.get(sessionId)) throw new IntakeError('session_moved', 'This session already moved', 409);
    if (sessionBusy(sessionId)) throw new IntakeError('session_busy', 'The session is working; move it once its turn ends', 409);
    const answer = exportAnswerSchema.safeParse(await exportSession(sessionId));
    if (!answer.success || answer.data.data.info.id !== sessionId) throw new IntakeError('export_failed', 'The session could not be read whole', 500);
    const exported = answer.data.data;
    if (exported.info.parentID) throw new IntakeError('child_session', 'This session belongs to another one; move that one instead', 400);
    const directory = exported.info.location?.directory;
    if (!directory) throw new IntakeError('no_directory', 'The session has no folder', 400);
    return { exported, directory };
  };

  return {
    async plan(nodeId: string, sessionId: string, routeIsSecure: boolean) {
      const { directory } = await loadSession(sessionId);
      const state = await readCheckoutState(directory);
      const origin = await originOf(state.projectRoot);
      if (!origin) throw new IntakeError('no_remote', 'The project has no remote the machine could fetch from', 400);
      const projects = z.object({ projects: z.array(z.object({ directory: z.string(), identity: z.string().nullable(), name: z.string() }).passthrough()) }).transform((answer) => answer.projects).safeParse(await ok(nodeId, 'GET', '/api/openchamber/node/projects'));
      const checkouts = projects.success ? projects.data.filter((project) => project.identity === origin.identity).map((project) => ({ directory: project.directory, name: project.name })) : [];
      return {
        identity: origin.identity,
        branch: state.branch,
        commit: state.commit,
        needsPush: !state.onRemote,
        canPush: !state.onRemote && state.branch !== null,
        uncommitted: state.patch.length > 0 || state.untracked.length > 0,
        newFiles: state.untracked.map((file) => file.path),
        routeIsSecure,
        checkouts,
      };
    },

    async move(nodeId: string, sessionId: string, request: { machine: string; projectDirectory: string; push: boolean; routeIsSecure: boolean }) {
      if (!movedSessions.startMove(sessionId)) throw new IntakeError('session_moving', 'This session is moving or already moved', 409);
      try {
        return await moveNow(nodeId, sessionId, request);
      } finally {
        movedSessions.endMove(sessionId);
      }
    },
  };

  async function moveNow(nodeId: string, sessionId: string, { machine, projectDirectory, push, routeIsSecure }: { machine: string; projectDirectory: string; push: boolean; routeIsSecure: boolean }) {
      const { exported, directory } = await loadSession(sessionId);
      const state = await readCheckoutState(directory);
      if (state.untracked.length > 0 && !routeIsSecure) {
        throw new IntakeError('insecure_route', 'The machine is reached over plain http right now, and the session has new files to copy; connect to the machine over HTTPS, SSH or the relay', 409);
      }
      if (!state.onRemote) {
        if (!state.branch) throw new IntakeError('commit_not_pushed', 'The session runs on a commit that is not on the remote; push it first', 409);
        if (!push) throw new IntakeError('push_required', `${state.branch} is not on the remote yet; it has to be pushed for the machine to get it`, 409);
        const pushed = await runGitCommand(state.checkout, ['push', '-u', 'origin', state.branch]);
        if (!pushed.success) throw new IntakeError('push_failed', `Pushing ${state.branch} failed: ${pushed.stderr.trim()}`, 409);
      }
      const prepared = z.object({ directory: z.string() }).safeParse(await ok(nodeId, 'POST', '/api/openchamber/node/checkout/prepare', {
        directory: projectDirectory,
        branch: state.branch,
        commit: state.commit,
        patch: state.patch ? Buffer.from(state.patch).toString('base64') : null,
        untracked: state.untracked,
      }, { timeoutMs: PREPARE_TIMEOUT_MS, requireSecureRoute: state.untracked.length > 0 }));
      if (!prepared.success) throw new IntakeError('machine_refused', 'The machine did not name the checkout it prepared', 502);
      const target = prepared.data.directory;
      const moves: [string, string][] = [[state.checkout, target], [directory, path.posix.join(target, path.relative(state.checkout, directory).split(path.sep).join('/'))]];
      if (state.projectRoot !== state.checkout) moves.push([state.projectRoot, projectDirectory]);
      const movedId = newSessionId(now());
      const origin = await hub();
      const { parentID: _parent, metadata: storedMetadata = {}, ...rest } = exported.info;
      const ownMetadata = ownMetadataSchema.safeParse(storedMetadata);
      const { movedTo: _earlier, ...openchamber } = ownMetadata.success ? ownMetadata.data.openchamber : {};
      const rewrittenMetadata = rewriteSessionPaths({ ...storedMetadata, openchamber }, moves);
      const metadata = isJsonObject(rewrittenMetadata) && isJsonObject(rewrittenMetadata.openchamber)
        ? { ...rewrittenMetadata, openchamber: { ...rewrittenMetadata.openchamber, movedFrom: { serverId: origin.serverId, label: origin.label, sessionId, directory, at: now() } } }
        : { openchamber: { movedFrom: { serverId: origin.serverId, label: origin.label, sessionId, directory, at: now() } } };
      const machineDirectory = moves[1]?.[1] ?? target;
      const location = { directory: machineDirectory };
      const rewrittenInfo = rewriteSessionPaths({ ...rest, id: movedId, location: { ...exported.info.location, directory } }, moves);
      if (!isJsonObject(rewrittenInfo)) throw new IntakeError('export_failed', 'The session could not be read whole', 500);
      const info = { ...rewrittenInfo, metadata };
      const messages = rewriteSessionPaths(inlineOutsideSources(exported.messages, [state.checkout, state.projectRoot]), moves);
      await ok(nodeId, 'POST', '/api/experimental/session/import', { info, messages, location }, { timeoutMs: IMPORT_TIMEOUT_MS });
      const movedTo: MovedTo = { nodeId, machine, sessionId: movedId, directory: machineDirectory, key: nodeKeyOf(nodeId, machineDirectory), at: now() };
      await movedSessions.mark(sessionId, movedTo);
      const pointer: MovedPointer = { movedTo: { ...movedTo, sourceSessionId: sessionId } };
      if (openWorkSchema.safeParse(storedMetadata).success) pointer.work = { state: 'done', doneAt: now() };
      await writeMetadata(sessionId, { openchamber: pointer });
      return { ...movedTo, pushed: !state.onRemote };
  }
}

const MOVED_GUARD_ROUTES = Object.freeze([
  /^\/api\/session\/([^/]+)\/(?:prompt|command|shell)$/,
  /^\/api\/experimental\/session\/([^/]+)\/skill$/,
  /^\/api\/message-queue\/sessions\/([^/]+)\/items$/,
  /^\/api\/openchamber\/sessions\/([^/]+)\/send$/,
]);

export const refuseMovedSessions = (movedTo: (sessionId: string) => MovedTo | null, isMoving: (sessionId: string) => boolean): RequestHandler => (req, res, next) => {
  if ((req.method ?? 'GET').toUpperCase() === 'POST') {
    for (const route of MOVED_GUARD_ROUTES) {
      const match = route.exec(req.path)?.[1];
      const sessionId = match ? decodeURIComponent(match) : null;
      if (sessionId && isMoving(sessionId)) {
        res.status(409).json({ error: 'This session is moving to another machine right now', code: 'session_moving' });
        return;
      }
      const moved = sessionId ? movedTo(sessionId) : null;
      if (moved) {
        res.status(409).json({ error: `This session moved to ${moved.machine}; continue it there`, code: 'session_moved', movedTo: moved });
        return;
      }
    }
  }
  next();
};
