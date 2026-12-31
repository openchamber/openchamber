import { z } from 'zod';
import { binding } from './native.js';
import { isMissingFileError } from './lib/shared/file-errors.js';
import { createKeyedSerializer } from './lib/shared/keyed-serializer.js';
import { withHashedSessionKeys } from './lib/notifications/session-key.js';
import type { JsonValue, SessionRecords } from './lib/notifications/contracts.js';

type Files = { fsPromises: Pick<typeof import('node:fs/promises'), 'readFile' | 'mkdir' | 'writeFile'>; path: Pick<typeof import('node:path'), 'dirname'> };
type Field = 'endpoint' | 'deviceToken';
const filter = binding<(rows: JsonValue[], field: Field, remove: Set<JsonValue>, add?: JsonValue, retainMalformed?: boolean) => JsonValue[]>('account.deviceFilter');
export const selectDevices = binding<<T>(sessions: [string, T[]][], field: Field, invalid: Set<string>, delivered?: Set<string>,
  bySession?: Map<string, string>) => T[]>('account.deviceSelect');
const stored = z.record(z.string(), z.json());
export function deviceStore({ fsPromises: fs, path }: Files, file: string, field: Field, normalize: (rows?: JsonValue) => JsonValue[]) {
  const web = field === 'endpoint';
  const key = web ? 'subscriptionsBySession' : 'tokensBySession';
  const label = web ? 'push subscriptions' : 'APNs tokens';
  const serialize = createKeyedSerializer();
  let migrated = false;
  async function read(): Promise<SessionRecords> {
    try {
      const data = JSON.parse(await fs.readFile(file, 'utf8'));
      if (data?.version !== 1) return {};
      const { bySession, changed } = withHashedSessionKeys(stored.safeParse(data[key]).data ?? {});
      if (changed && !migrated) {
        migrated = true;
        const detail = web ? 'hashed keys' : 'hashed session keys';
        void update(() => {}).catch(error => console.warn(`Failed to rewrite ${label} with ${detail}:`, error));
      }
      return bySession;
    } catch (error) {
      if (!isMissingFileError(error)) console.warn(`Failed to read ${label} file:`, error);
      return {};
    }
  }
  function update(mutate: (rows: SessionRecords) => void) {
    return serialize(file, async () => {
      if (web) await fs.mkdir(path.dirname(file), { recursive: true });
      const rows = { ...await read() };
      mutate(rows);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify({ version: 1, [key]: rows }, null, 2), { encoding: 'utf8', mode: 0o600 });
      return rows;
    });
  }
  const id = (entry: JsonValue) => z.looseObject({ [field]: z.string() }).safeParse(entry).data?.[field];
  const entries = (row?: JsonValue) => web && Array.isArray(row) ? row : normalize(row);
  return {
    read,
    add: (session: string, target: string, value: JsonValue) => update(rows => {
      rows[session] = filter(entries(rows[session]), field, new Set([target]), value);
    }),
    async remove(target: JsonValue, session?: string) {
      let removed = false;
      const rows = await update(current => {
        for (const token of session ? [session] : Object.keys(current)) {
          if (web && !session && !Array.isArray(current[token])) continue;
          const before = entries(current[token]);
          const after = filter(before, field, new Set([target]));
          removed ||= before.length > after.length;
          if (after.length) current[token] = after;
          else delete current[token];
        }
      });
      return removed && !Object.values(rows).some(row => normalize(row).some(entry => id(entry) === target));
    },
    async removeDevices(keys: string[], keep: Set<string>) {
      await update(rows => {
        const targets = new Set<JsonValue>();
        for (const session of keys) for (const entry of normalize(rows[session])) {
          const target = id(entry);
          if (target !== undefined) targets.add(target);
        }
        for (const [session, row] of Object.entries(rows)) {
          if (keep.has(session) || (web && !Array.isArray(row))) continue;
          const next = filter(entries(row), field, targets, undefined, true);
          if (next.length) rows[session] = next;
          else delete rows[session];
        }
      });
    },
  };
}
