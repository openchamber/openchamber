import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { createNotificationChannelAccounts as Factory, StoredNotificationChannel as Channel, PublicNotificationChannel } from '../../../contracts/lib/notifications/channel-accounts.js';

export const notificationChannelsPersistPath = (root: string) => path.join(root, 'notification-channels.json');
const text = (size = 256) => z.string().min(1).max(size);
const account = z.strictObject({
  id: text(), login: text().nullable(), name: text().optional(), token: text(4096),
  connectedAt: z.number().int().nonnegative(), status: z.enum(['valid', 'invalid']), invalidReason: text().optional(),
});
const channel = z.strictObject({ revision: z.string().uuid().optional(), instance: text(2048), account });
const schema = z.strictObject({ version: z.literal(1), channels: z.record(text(64), channel) });
type Channels = z.infer<typeof schema>['channels'];
type Input = Parameters<ReturnType<typeof Factory>['set']>[1];
const view = binding<(value?: Channel) => PublicNotificationChannel | null>('account.channelView');
const connect = binding<(pending: Map<string, symbol>, id: string, expected: symbol | undefined, input: Input,
  now: () => number, uuid: typeof randomUUID) => Channel | null>('account.channelConnect');
const invalidate = binding<(value: Channel | undefined, reason: string, expected?: Channel) => boolean>('account.channelInvalidate');

export const createNotificationChannelAccounts: typeof Factory = ({ persistPath: file, now = Date.now, fsImpl = fs }) => {
  const pending = new Map<string, symbol>();
  const serialize = createKeyedSerializer();
  let sequence = 0;
  async function read(): Promise<Channels> {
    try {
      const raw = await fsImpl.readFile(file, 'utf8');
      return raw.trim() ? schema.parse(JSON.parse(raw)).channels : {};
    } catch (cause) {
      if (isMissingFileError(cause)) return {};
      throw Object.assign(new Error(`Notification channel accounts could not be read: ${file}`), { code: 'INVALID_NOTIFICATION_CHANNELS_STORE', cause });
    }
  }
  const change = <T>(update: (channels: Channels) => T) => serialize(file, async () => {
    const channels = await read();
    const result = update(channels);
    const parsed = schema.safeParse({ version: 1, channels });
    if (!parsed.success) throw new Error('Invalid notification channel accounts store');
    await fsImpl.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}-${now()}-${++sequence}`;
    await fsImpl.writeFile(tmp, `${JSON.stringify(parsed.data, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await fsImpl.rename(tmp, file);
    await fsImpl.chmod(file, 0o600);
    return result;
  });
  return Object.freeze<ReturnType<typeof Factory>>({
    beginConnect(id) {
      const revision = Symbol();
      pending.set(id, revision);
      return revision;
    },
    cancelConnect: id => pending.delete(id),
    read: async id => (await read())[id] ?? null,
    publicView: async id => view((await read())[id]),
    list: async () => Object.fromEntries(Object.entries(await read()).map(([id, value]) => [id, view(value)])),
    set: (id, { instance, token, account }, expected) => change(channels => {
      const value = connect(pending, id, expected, { instance, token, account }, now, randomUUID);
      if (!value) return null;
      channels[id] = value;
      return view(value);
    }),
    markInvalid: (id, reason = 'unauthorized', expected) => change(channels => invalidate(channels[id], reason, expected)),
    remove(id) {
      pending.delete(id);
      return change(channels => {
        const existed = Boolean(channels[id]);
        delete channels[id];
        return existed;
      });
    },
  });
};
