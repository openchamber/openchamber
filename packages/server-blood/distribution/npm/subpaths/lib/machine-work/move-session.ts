import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import { IntakeError, MAX_CARRIED_FILE_BYTES, MAX_CARRIED_TOTAL_BYTES } from '../../machine-intake.js';
import { binding } from '../../native.js';
import { runGitCommand } from '../git/service.js';
import { readWaitingSign } from '../session-work/state.js';
import type * as API from '../../../contracts/lib/machine-work/move-session.js';

type Json = Parameters<typeof API.rewriteSessionPaths>[0];
type Row = { [key: string]: Json };
type Moves = Parameters<typeof API.rewriteSessionPaths>[1];
const rewrite = binding<(text: string, moves: Moves) => string>('machineWork.rewritePaths');
const outside = binding<(files: Json[], roots: readonly string[]) => boolean[]>('machineWork.outsideSources');
const text = z.string();
const row = z.record(text, z.json());
const time = z.number().optional().catch(undefined);
const times = z.object({ idle: time, busy: time });
const own = z.object({ openchamber: row });
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const exportedSchema = z.object({
  info: z.object({
    id: text, parentID: text.optional(), location: z.object({ directory: text }).catchall(z.json()).optional(), metadata: row.optional(),
  }).catchall(z.json()),
  messages: z.array(row),
});
export const exportAnswerSchema = z.object({ data: exportedSchema });
export const checkoutStateSchema = z.object({
  checkout: text, projectRoot: text, branch: text.nullable(), commit: text, onRemote: z.boolean(), patch: text,
  untracked: z.array(z.object({ path: text, content: text, mode: z.number() })),
});

const clock = { at: 0, count: 0 };
export const newSessionId: typeof API.newSessionId = (timestamp = Date.now()) => {
  if (timestamp !== clock.at) Object.assign(clock, { at: timestamp, count: 0 });
  clock.count++;
  const order = BigInt.asUintN(48, ~(BigInt(timestamp) * 4096n + BigInt(clock.count)));
  const random = Array.from(crypto.randomBytes(14), byte => alphabet[byte % alphabet.length]).join('');
  return `ses_${order.toString(16).padStart(12, '0')}${random}`;
};

const isRow = (value: Json | undefined): value is Row => Object(value) === value && !Array.isArray(value);
export const rewriteSessionPaths: typeof API.rewriteSessionPaths = (value, moves) =>
  JSON.parse(rewrite(JSON.stringify(value) ?? 'null', moves));
export const inlineOutsideSources: typeof API.inlineOutsideSources = (messages, roots) => messages.map(message => {
  const { files } = message;
  if (!Array.isArray(files)) return message;
  const inline = outside(files, roots);
  return { ...message, files: files.map((file, index) => inline[index] && isRow(file) ? { ...file, source: { type: 'inline' } } : file) };
});

async function ask(directory: string, ...args: string[]) {
  const result = await runGitCommand(directory, args);
  return result.success ? result.stdout.trim() : '';
}
async function read(directory: string, what: string, ...args: string[]) {
  const result = await runGitCommand(directory, args);
  if (result.success) return result.stdout;
  throw new IntakeError('git_failed', `${what} could not be read: ${result.stderr.trim() || result.message || 'git failed'}`, 409);
}
export const readCheckoutState: typeof API.readCheckoutState = async directory => {
  const checkout = await ask(directory, 'rev-parse', '--show-toplevel');
  if (!checkout) throw new IntakeError('not_a_repository', 'The session does not run in a git checkout', 400);
  const common = await ask(checkout, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  const branch = await ask(checkout, 'symbolic-ref', '--short', '-q', 'HEAD') || null;
  const commit = await ask(checkout, 'rev-parse', 'HEAD');
  if (!commit) throw new IntakeError('no_commit', 'The checkout has no commit yet', 400);
  const onRemote = Boolean(await ask(checkout, 'branch', '-r', '--contains', commit));
  const patch = await read(checkout, 'The uncommitted changes', 'diff', '--binary', '-M', 'HEAD');
  const listed = await read(checkout, 'The new files', 'ls-files', '--others', '--exclude-standard', '-z');
  const untracked = [];
  let total = Buffer.byteLength(patch);
  for (const path of listed.split('\0').filter(Boolean)) {
    const file = join(checkout, path);
    const found = await fs.lstat(file).catch(() => null);
    if (!found?.isFile()) continue;
    if (found.size > MAX_CARRIED_FILE_BYTES) {
      throw new IntakeError('file_too_large', `${path} is new and larger than 1 MB; commit it or remove it first`, 413);
    }
    total += found.size;
    untracked.push({ path, content: await fs.readFile(file, 'base64'), mode: found.mode & 0o777 });
  }
  if (total > MAX_CARRIED_TOTAL_BYTES) {
    throw new IntakeError('files_too_large', 'The uncommitted changes add up to more than 8 MB; commit them first', 413);
  }
  const projectRoot = basename(common) === '.git' ? dirname(common) : checkout;
  return { checkout, projectRoot, branch, commit, onRemote, patch, untracked };
};

export const rewriteExport: typeof API.rewriteExport = (exported, moves, id, movedFrom) => {
  const { metadata = {}, ...rest } = exported.info;
  const { movedTo: _movedTo, ...openchamber } = own.safeParse(metadata).data?.openchamber ?? {};
  const turn = times.safeParse(rest.time).data;
  const sign = readWaitingSign(metadata);
  if (sign && sign.at < Math.max(turn?.idle ?? 0, turn?.busy ?? 0)) delete openchamber.turnSigns;
  const source = z.json().parse({ ...rest, id, metadata: { ...metadata, openchamber } });
  const info = rewriteSessionPaths(source, moves);
  if (!isRow(info)) throw new IntakeError('export_failed', 'The session could not be read whole', 500);
  const saved = isRow(info.metadata) ? info.metadata : {};
  const marks = isRow(saved.openchamber) ? saved.openchamber : {};
  info.metadata = { ...saved, openchamber: { ...marks, movedFrom } };
  const messages = inlineOutsideSources(exported.messages, moves.map(([from]) => from)).map(message => rewriteSessionPaths(message, moves));
  return { info, messages };
};
