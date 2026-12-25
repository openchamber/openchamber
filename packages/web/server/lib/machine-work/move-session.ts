import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { runGitCommand } from '../git/service.js';
import { readWaitingSign } from '../session-work/state.js';
import { IntakeError, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from './intake.js';

export const exportedSchema = z.object({
  info: z.object({ id: z.string(), parentID: z.string().optional(), location: z.object({ directory: z.string() }).catchall(z.json()).optional(), metadata: z.record(z.string(), z.json()).optional() }).catchall(z.json()),
  messages: z.array(z.record(z.string(), z.json())),
});
export const exportAnswerSchema = z.object({ data: exportedSchema });
const fileUriSourceSchema = z.object({ source: z.object({ type: z.literal('uri'), uri: z.string() }) });
const ownMetadataSchema = z.object({ openchamber: z.record(z.string(), z.json()) }).catchall(z.json());
const turnTimesSchema = z.object({ idle: z.number().optional().catch(undefined), busy: z.number().optional().catch(undefined) });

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

const FILE_SCHEME = 'file://';

const splitFileUri = (uri: string) => {
  const rest = uri.slice(FILE_SCHEME.length);
  const cut = rest.search(/[?#]/);
  const raw = cut === -1 ? rest : rest.slice(0, cut);
  const suffix = cut === -1 ? '' : rest.slice(cut);
  try {
    return { local: decodeURIComponent(raw), suffix, encode: (value: string) => value.split('/').map(encodeURIComponent).join('/') };
  } catch {
    return { local: raw, suffix, encode: (value: string) => value };
  }
};

export const rewriteSessionPaths = (value: Json, moves: readonly [string, string][]): Json => {
  const sorted = [...moves].sort((left, right) => right[0].length - left[0].length);
  const walk = (node: Json): Json => {
    if (isJsonText(node)) {
      if (node.startsWith(FILE_SCHEME)) {
        const { local, suffix, encode } = splitFileUri(node);
        const moved = rewritePrefix(local, sorted);
        return moved === local ? node : `${FILE_SCHEME}${encode(moved)}${suffix}`;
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
      if (!uri?.startsWith(FILE_SCHEME) || !isJsonObject(file)) return file;
      const { local } = splitFileUri(uri);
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

export const checkoutStateSchema = z.object({
  checkout: z.string(), projectRoot: z.string(), branch: z.string().nullable(), commit: z.string(),
  onRemote: z.boolean(), patch: z.string(), untracked: z.array(z.object({ path: z.string(), content: z.string(), mode: z.number() })),
});

export const readCheckoutState = async (directory: string): Promise<z.infer<typeof checkoutStateSchema>> => {
  const top = (await git(directory, ['rev-parse', '--show-toplevel']))?.trim();
  if (!top) throw new IntakeError('not_a_repository', 'The session does not run in a git checkout', 400);
  const commonDir = (await git(top, ['rev-parse', '--path-format=absolute', '--git-common-dir']))?.trim() ?? null;
  const projectRoot = commonDir && path.basename(commonDir) === '.git' ? path.dirname(commonDir) : top;
  const branch = (await git(top, ['symbolic-ref', '--short', '-q', 'HEAD']))?.trim() || null;
  const commit = (await git(top, ['rev-parse', 'HEAD']))?.trim();
  if (!commit) throw new IntakeError('no_commit', 'The checkout has no commit yet', 400);
  const onRemote = ((await git(top, ['branch', '-r', '--contains', commit])) ?? '').trim().length > 0;
  const patch = await gitOrFail(top, ['diff', '--binary', '-M', 'HEAD'], 'The uncommitted changes');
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

export function rewriteExport(exported: z.infer<typeof exportedSchema>, moves: readonly [string, string][], movedId: string, movedFrom: Json) {
  const { metadata: storedMetadata = {}, ...rest } = exported.info;
  const { movedTo: _earlier, ...openchamber } = ownMetadataSchema.safeParse(storedMetadata).data?.openchamber ?? {};
  const times = turnTimesSchema.safeParse(rest.time).data;
  const sign = readWaitingSign(storedMetadata);
  if (sign && sign.at < Math.max(times?.idle ?? 0, times?.busy ?? 0)) delete openchamber.turnSigns;
  const info = rewriteSessionPaths(z.json().parse({ ...rest, id: movedId, metadata: { ...storedMetadata, openchamber } }), moves);
  if (!isJsonObject(info)) throw new IntakeError('export_failed', 'The session could not be read whole', 500);
  const metadata = isJsonObject(info.metadata) ? info.metadata : {};
  const rewrittenMetadata = isJsonObject(metadata.openchamber) ? metadata.openchamber : {};
  info.metadata = { ...metadata, openchamber: { ...rewrittenMetadata, movedFrom } };
  const messages = inlineOutsideSources(exported.messages, moves.map(([source]) => source)).map((message) => rewriteSessionPaths(message, moves));
  return { info, messages };
}
