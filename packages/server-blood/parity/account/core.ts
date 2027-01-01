// The old server's own account library, taken from its checkout. It stands for a phone of the same
// person, and it opens what either server sealed: what it cannot read, an old server cannot read.
import path from 'node:path';
import type { Json } from '../model.ts';
import { ORIGIN, type Service } from './service.ts';

export type Phone = { id: string; runtime: any; state: () => any; account: string };

export async function openCore(old: string) {
  const core = await import(path.join(old, 'packages/account-core/src/index.ts')) as any;
  const sync = path.join(old, 'packages/web/server/lib/account-sync');
  const { createObjectCodec } = await import(path.join(sync, 'object-codec.ts')) as any;
  const { nodeCompression } = await import(path.join(sync, 'compression.ts')) as any;

  const phone = async (service: Service, account = 'acc_first', kind: 'mobile' | 'browser' = 'mobile'): Promise<Phone> => {
    const device = service.addDevice(account, { deviceName: 'Invented phone', kind, platform: 'ios', appVersion: '1.0.0' });
    let keys: any = null;
    let state: any = null;
    const make = async () => {
      const enc = await core.generateEcdhPair(true); const sign = await core.generateEcdsaPair(true);
      return core.softwareDeviceKeysFromJwk(await core.exportEcPrivateJwk(enc.privateKey), await core.exportEcPrivateJwk(sign.privateKey));
    };
    const store = { read: async () => state, write: async (next: any) => { state = next; }, remove: async () => { state = null; keys = null; },
      deviceKeys: async (create: boolean) => { if (!keys && create) { keys = await make(); state ??= { deviceId: device.id, keyspaces: {}, pending: null }; } return keys; } };
    const runtime = core.createAccountKeysRuntime({
      storeFor: () => store, forgetAccount: async () => undefined, credentials: () => [{ accountId: account, apiUrl: ORIGIN, token: device.token, deviceId: device.id }],
      openChannel: () => () => undefined, broadcast: () => undefined, logger: { warn: () => undefined, info: () => undefined }, deviceKind: kind,
      timers: { after: (call: () => void, ms: number) => { const timer = setTimeout(call, Math.min(ms, 500)); return () => clearTimeout(timer); }, every: () => () => undefined },
    });
    runtime.start();
    await runtime.refresh();
    return { id: device.id, runtime, account, state: () => runtime.status()[0] };
  };

  // Everything of one kind the service holds, opened with the key of a member.
  const items = async (service: Service, member: Phone, namespace: string): Promise<Json[]> => {
    let access: any = null;
    member.runtime.onKeys((_: string, found: any) => { access = found; })();
    if (!access) return ['<the phone holds no key>'];
    const codec = createObjectCodec(access, nodeCompression);
    const store = service.keysOf(member.account);
    const out: Json[] = [];
    for (const row of store.spaces.get(namespace)?.rows.values() ?? []) {
      const bytes = row.body === undefined ? store.blobs.get(row.blobId ?? '')?.bytes : Buffer.from(row.body, 'base64url');
      try {
        const opened = await codec.open(namespace, row.oid, new Uint8Array(bytes as Buffer));
        const text = opened.item ? Buffer.from(opened.item.body).toString('utf8') : null;
        let body: Json = text;
        try { body = JSON.parse(text ?? '') as Json; } catch { /* text */ }
        out.push({ key: opened.header.k, schema: opened.header.s, q: opened.header.q, device: opened.header.d, deleted: opened.header.del, type: opened.header.ct, meta: opened.header.m, generation: opened.generation, where: row.body === undefined ? 'blob' : 'inline', same: opened.derivedOid === row.oid, body });
      } catch (error) { out.push(`<cannot open: ${error instanceof Error ? error.message : error}>`); }
    }
    return out.sort((a: any, b: any) => String(a.key ?? a).localeCompare(String(b.key ?? b)));
  };
  return { core, phone, items };
}
export type Core = Awaited<ReturnType<typeof openCore>>;
