import { createHash, randomUUID } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/pools/artifacts.js';

const fileLimit = 4194304;
const totalLimit = 5242880;
const filename = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,119}$/);
const details = z.strictObject({
  kind: z.enum(['screenshot', 'before', 'after', 'test', 'file', 'measurement']),
  label: z.string().trim().min(1).max(240), pair: z.string().trim().min(1).max(96).optional(),
});
export const artifactInputs: typeof API.artifactInputs = z.array(details.extend({
  name: filename.optional(), text: z.string().min(1).max(32000).optional(),
}).refine(row => (row.name === undefined) !== (row.text === undefined), 'Send either name or text')).max(8);
export const capturedArtifacts = z.array(z.string().min(1).max(4 * Math.ceil(fileLimit / 3))).max(8);
const stored = details.extend({
  id: z.uuid(), name: filename, size: z.number().int().positive().max(fileLimit),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream', 'text/plain']),
});
export const storedArtifacts: typeof API.storedArtifacts = z.array(stored).max(8);
const prompt = binding<(stem: string) => string>('pools.prompt');
const mimeOf = binding<(kind: string, data: Buffer, total: number, encoded: string, expected?: Buffer) =>
  z.output<typeof stored>['mime'] | null | undefined>('pools.mime');
function prefix(fence: string) {
  if (!fence) throw new Error('Missing squad claim');
  return `oc-squad-${createHash('sha256').update(fence).digest('hex').slice(0, 32)}-`;
}
export const artifactPrompt: typeof API.artifactPrompt = fence => prompt(prefix(fence));
function staged(file: string, remaining: number) {
  const before = lstatSync(file, { bigint: true });
  if (!before.isFile() || before.nlink !== 1n) throw new Error('Expected a regular file');
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || stat.dev !== before.dev || stat.ino !== before.ino ||
        (process.getuid && stat.uid !== BigInt(process.getuid())) || stat.size <= 0n ||
        stat.size > Math.min(fileLimit, remaining)) throw new Error('Invalid staged file');
    const bytes = Buffer.alloc(Number(stat.size));
    let offset = 0;
    while (offset < bytes.length) {
      const read = readSync(fd, bytes, offset, bytes.length - offset, null);
      if (!read) throw new Error('Incomplete staged file');
      offset += read;
    }
    return bytes;
  } finally { closeSync(fd); }
}
export const captureArtifacts: typeof API.captureArtifacts = (fence, inputs) => {
  const stem = prefix(fence);
  let remaining = totalLimit;
  return artifactInputs.parse(inputs).map(({ name, text }) => {
    try {
      const bytes = name ? staged(join(tmpdir(), stem + name), remaining) : Buffer.from(text ?? '');
      remaining -= bytes.length;
      if (remaining < 0) throw new Error('Report too large');
      return bytes.toString('base64');
    } catch { throw new OpenChamberControlError('Check the staged squad file, its name and size. Max 4 MiB each, 5 MiB total.', 400); }
  });
};
export const discardStagedArtifacts: typeof API.discardStagedArtifacts = (fence, inputs) => {
  const stem = prefix(fence);
  for (const { name } of artifactInputs.parse(inputs)) if (name) {
    try { unlinkSync(join(tmpdir(), stem + name)); } catch { continue; }
  }
};
export const saveArtifacts: typeof API.saveArtifacts = (db, pool, task, inputs, captured) => {
  if (db.get('SELECT 1 FROM pool_artifact_revocations WHERE pool=?', [pool])) {
    throw new OpenChamberControlError('The squad owner was deleted. Send the report without attachments.', 403);
  }
  const files = capturedArtifacts.parse(captured);
  const items = artifactInputs.parse(inputs);
  if (items.length !== files.length) throw new OpenChamberControlError('Missing squad artifacts', 400);
  let total = 0;
  const rows = items.map(({ name, text, ...description }, index) => {
    const encoded = files[index] ?? '';
    const bytes = Buffer.from(encoded, 'base64');
    total += bytes.length;
    const mime = mimeOf(description.kind, bytes, total, encoded, text === undefined ? undefined : Buffer.from(text));
    if (mime === null) throw new OpenChamberControlError('Invalid squad artifact', 400);
    if (!mime) throw new OpenChamberControlError('A squad screenshot requires a PNG, JPEG or WebP file.', 400);
    const meta = stored.parse({ ...description, id: randomUUID(), name: name ?? `${description.kind}.txt`, size: bytes.length, mime });
    return { meta, bytes };
  });
  const usage = db.get('SELECT sum(length(content)) AS bytes FROM pool_artifacts WHERE pool=?', [pool]);
  if (Number(usage?.bytes) + total > 134217728) throw new OpenChamberControlError('This squad has reached the 128 MiB artifact limit.', 413);
  for (const { meta, bytes } of rows) db.run('INSERT INTO pool_artifacts(id,pool,task,metadata,content) VALUES(?,?,?,?,?)',
    [meta.id, pool, task, JSON.stringify(meta), bytes]);
  return rows.map(row => row.meta);
};
export const readArtifact: typeof API.readArtifact = (db, owner, pool, task, artifact) => {
  const row = db.get(`SELECT a.metadata,a.content FROM pool_artifacts a JOIN pools p ON p.id=a.pool
    WHERE p.owner=? AND a.pool=? AND a.task=? AND a.id=? AND length(a.content) BETWEEN 1 AND ?
    AND EXISTS (SELECT 1 FROM json_each(p.body,'$.tasks') t, json_tree(t.value) j
      WHERE json_extract(t.value,'$.key')=a.task AND j.key='id' AND j.atom=a.id
        AND j.path GLOB '*.artifacts[[]*]')`, [owner, pool, task, artifact, fileLimit]);
  if (!row || !isString(row.metadata) || !(row.content instanceof Uint8Array)) throw new OpenChamberControlError('Squad artifact not found', 404);
  const { id, name, mime, size } = stored.parse(JSON.parse(row.metadata));
  if (id !== artifact || size !== row.content.length) throw new OpenChamberControlError('Damaged squad artifact', 500);
  return { id, name, mime, base64: Buffer.from(row.content).toString('base64') };
};
