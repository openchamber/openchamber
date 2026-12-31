import fs from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { SpaceError, spaceErrorProperty } from './errors.js';
import { requireSpaceId } from './labels.js';
import { spaceTaskTitleSchema, sanitizeSpaceTaskTitle } from './task-title.js';
import { MAX_SETUP_COMMANDS, MAX_SETUP_COMMAND_LENGTH, MAX_KEPT_OUTPUT_CHARACTERS } from './space-setup.js';
import type { SpaceRecordRead } from '../../../contracts/lib/spaces/space-records.js';
export type { SpaceRecordRead } from '../../../contracts/lib/spaces/space-records.js';

export const domainSchema = z.string().regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/);
export const networkSchema = z.object({
  mode: z.enum(['allowlist', 'open']), domains: z.array(domainSchema).max(200).default([]),
});
const identifier = () => z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
export const providerIdSchema = identifier();
const upstream = z.string().url().refine(value => {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}, 'http or https');
export const secretSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('env'), name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,255}$/) }),
  z.strictObject({ kind: z.literal('typed') }),
  z.strictObject({ kind: z.literal('stored'), integration: identifier() }),
]);
const field = () => z.string().regex(/^[a-z0-9-]{1,64}$/);
export const grantSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('model'), id: identifier(), provider: identifier(), upstream, header: field(), source: secretSourceSchema }),
  z.strictObject({ kind: z.literal('domain'), id: identifier(), upstream }),
  z.strictObject({ kind: z.literal('login'), id: identifier(), provider: identifier(), method: field() }),
  z.strictObject({ kind: z.literal('custom'), id: identifier(), provider: identifier() }),
]);
const total = z.number().int().min(1).max(MAX_SETUP_COMMANDS);
const setup = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('running'), total, startedAt: z.string() }),
  z.strictObject({ state: z.literal('done'), total, finishedAt: z.string() }),
  z.strictObject({
    state: z.literal('failed'), total, index: z.number().int().min(0).max(MAX_SETUP_COMMANDS - 1),
    command: z.string().max(MAX_SETUP_COMMAND_LENGTH), exitCode: z.number().int().nullable(), timedOut: z.boolean(),
    output: z.string().max(MAX_KEPT_OUTPUT_CHARACTERS), startedAt: z.string().optional(), finishedAt: z.string(),
  }),
]);
const pathField = z.string().min(1).nullable().default(null);
const record = z.object({
  version: z.literal(1), placeId: z.string().min(1).default('docker'), name: z.string().nullable().default(null),
  taskTitle: spaceTaskTitleSchema.nullable().default(null), created: z.string().nullable().default(null),
  network: networkSchema, repository: pathField, spacePath: pathField, projectPath: pathField,
  base: z.string().regex(/^[0-9a-f]{40}$|^[0-9a-f]{64}$/).nullable().default(null),
  history: z.enum(['pending', 'sent', 'already_complete', 'host_shallow', 'failed']).default('pending'),
  grants: z.array(grantSchema).max(100).default([]), setup: setup.nullable().default(null),
});
export type SpaceRecord = z.infer<typeof record>;
export type SpaceNetwork = z.infer<typeof networkSchema>;
export type SpaceGrant = z.infer<typeof grantSchema>;
export type SecretSource = z.infer<typeof secretSourceSchema>;
type Input = z.input<typeof record>;
type Title = SpaceRecord['taskTitle'];
const choose = binding<(previous: Title, title: string, by: 'user' | 'agent') =>
  { applied: boolean; taskTitle: Title; write: boolean }>('isolated.title');
const problem = <Cause,>(cause: Cause) => spaceErrorProperty(cause, 'code') ?? spaceErrorProperty(cause, 'message') ?? cause;
const stored = z.looseObject({ grants: z.unknown(), setup: z.unknown(), taskTitle: z.unknown() });

export function createSpaceRecords({ dataDir, logger = console }: { dataDir: string; logger?: Pick<Console, 'warn'> }) {
  const dir = join(dataDir, 'spaces', 'records');
  const file = (id: string) => join(dir, `${requireSpaceId(id)}.json`);
  const warn = (message: string) => logger.warn?.(`[spaces] ${message}`);
  const read = (id: string): SpaceRecordRead => {
    const path = file(id);
    let raw: string;
    try { raw = fs.readFileSync(path, 'utf8'); }
    catch (error) {
      if (spaceErrorProperty(error, 'code') === 'ENOENT') return { status: 'missing', record: null };
      warn(`could not read the record of space ${id}: ${problem(error)}`);
      return { status: 'unreadable', record: null };
    }
    const label = `the record of space ${id}`;
    const unreadable = (): SpaceRecordRead => {
      warn(`${label} is not one this host wrote`);
      return { status: 'unreadable', record: null };
    };
    try {
      const data = stored.parse(JSON.parse(raw));
      if (Array.isArray(data.grants)) {
        const valid = data.grants.filter(value => grantSchema.safeParse(value).success);
        const missing = data.grants.length - valid.length;
        if (missing) warn(`${label} holds ${missing} grant(s) this host cannot read; they are left out`);
        data.grants = valid;
      }
      for (const [key, schema, item] of [['setup', setup, 'setup'], ['taskTitle', spaceTaskTitleSchema, 'task title']] as const) {
        if (data[key] == null || schema.safeParse(data[key]).success) continue;
        warn(`${label} holds a ${item} this host cannot read; it is left out`);
        data[key] = null;
      }
      const result = record.safeParse(data);
      return result.success ? { status: 'ok', record: result.data } : unreadable();
    } catch { return unreadable(); }
  };
  const write = (id: string, input: Omit<Input, 'version'> & { version?: 1 }) => {
    const checked = record.parse({ version: 1, ...input });
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const path = file(id);
    const temp = `${path}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(checked, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(temp, path);
    return checked;
  };
  const update = (id: string, changes: Partial<Input>): SpaceRecordRead => {
    const current = read(id);
    return current.status === 'ok' ? { status: 'ok', record: write(id, { ...current.record, ...changes }) } : current;
  };
  const remove = (id: string) => {
    try { fs.rmSync(file(id), { force: true }); }
    catch (error) { warn(`could not remove the record of space ${id}: ${problem(error)}`); }
  };
  const list = () => {
    let files;
    try { files = fs.readdirSync(dir); }
    catch (error) {
      if (spaceErrorProperty(error, 'code') !== 'ENOENT') warn(`could not list the records: ${problem(error)}`);
      return [];
    }
    return files.flatMap(name => {
      if (!/^[a-f0-9]{12}\.json$/.test(name)) return [];
      const id = name.slice(0, -5);
      const current = read(id);
      return current.status === 'ok' ? [{ id, record: current.record }] : [];
    });
  };
  const setTaskTitle = (id: string, { title, by }: { title: unknown; by: 'user' | 'agent' }) => {
    z.enum(['user', 'agent']).parse(by);
    const current = read(id);
    if (current.status !== 'ok') throw new SpaceError('space_record_unreadable', 'The space record cannot be read.');
    const { applied, taskTitle, write: changed } = choose(current.record.taskTitle, sanitizeSpaceTaskTitle(title), by);
    if (changed) write(id, { ...current.record, taskTitle });
    return { applied, taskTitle };
  };
  return { read, write, update, remove, list, setTaskTitle };
}
