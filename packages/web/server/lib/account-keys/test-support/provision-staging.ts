import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

const args = process.argv.slice(2);
const backendOption = args.indexOf('--backend');
const backendDir = backendOption < 0 ? undefined : args[backendOption + 1];
const [command, ...rest] = args.filter((_, index) => index !== backendOption && index !== backendOption + 1);
const API = process.env.OPENCHAMBER_ACCOUNT_API_URL?.trim().replace(/\/+$/, '');
const SITE = process.env.OPENCHAMBER_ACCOUNT_SITE_URL?.trim().replace(/\/+$/, '');
if (!API || !SITE || !backendDir || backendDir.startsWith('--') || !command) {
  console.error('Usage: OPENCHAMBER_ACCOUNT_API_URL=<api> OPENCHAMBER_ACCOUNT_SITE_URL=<site> bun provision-staging.ts --backend <apps/api> <command> [args...]');
  process.exit(1);
}
const hex = (text: string) => createHash('sha256').update(text).digest('hex');
const randomHex = (bytes: number) => randomBytes(bytes).toString('hex');
const d1 = (sql: string) => execFileSync('bunx', ['wrangler', 'd1', 'execute', 'openchamber-account-staging', '--remote', '--env', 'staging', '--json', '--command', sql], {
  cwd: backendDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
});
const provisionedSchema = z.object({ accountId: z.string(), email: z.string(), session: z.string(), devices: z.array(z.object({ id: z.string(), token: z.string(), dataDir: z.string() })) });
type Provisioned = z.infer<typeof provisionedSchema>;
const siteCall = (provisioned: Provisioned, method: string, route: string, body?: { confirmEmail: string } | { userCode: string; decision: 'approve' }) => {
  const headers = new Headers({ cookie: `__Host-oc_session_stg=${provisioned.session}`, origin: SITE });
  if (body) headers.set('content-type', 'application/json');
  return fetch(`${API}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
};

if (command === 'create') {
  const t = Math.floor(Date.now() / 1000);
  const provisioned: Provisioned = {
    accountId: `acc_page${randomHex(11)}`,
    email: `account-page-${randomHex(4)}@example.invalid`,
    session: randomHex(32),
    devices: rest.map((dataDir) => ({ id: `dev_page${randomHex(11)}`, token: `oc_app_${randomHex(32)}`, dataDir: path.resolve(dataDir) })),
  };
  d1([
    `INSERT INTO accounts (id, workos_user_id, email, email_verified, first_name, created_at, updated_at) VALUES ('${provisioned.accountId}', 'user_page_${randomHex(8)}', '${provisioned.email}', 1, 'Page', ${t}, ${t})`,
    `INSERT INTO account_sessions (token_hash, account_id, created_at, authenticated_at, expires_at, last_seen_at) VALUES ('${hex(provisioned.session)}', '${provisioned.accountId}', ${t}, ${t}, ${t + 4 * 3600}, ${t})`,
    ...provisioned.devices.flatMap((device, index) => [
      `INSERT INTO devices (id, owner_account_id, enrolled_by_account_id, name, kind, created_at) VALUES ('${device.id}', '${provisioned.accountId}', '${provisioned.accountId}', 'Machine ${String.fromCharCode(65 + index)}', 'desktop', ${t})`,
      `INSERT INTO device_tokens (token_hash, device_id, created_at) VALUES ('${hex(device.token)}', '${device.id}', ${t})`,
    ]),
  ].join('; '));
  const profile = { id: provisioned.accountId, email: provisioned.email, emailVerified: true, pendingEmail: null, firstName: 'Page', lastName: null, avatarUrl: null, managed: null, createdAt: t };
  for (const device of provisioned.devices) {
    await fs.mkdir(device.dataDir, { recursive: true });
    await fs.writeFile(path.join(device.dataDir, 'openchamber-account.json'), JSON.stringify({
      version: 1,
      accounts: [{ apiUrl: API, accountId: provisioned.accountId, deviceId: device.id, siteUrl: SITE, token: device.token, profile, avatar: null, installId: null, signedInAt: Date.now(), checkedAt: Date.now() }],
      pendingRevocations: [],
    }), { mode: 0o600 });
  }
  console.log(JSON.stringify(provisioned));
} else if (command === 'add-device') {
  const file = rest[0] ?? '';
  const provisioned = provisionedSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  const t = Math.floor(Date.now() / 1000);
  const device = { id: `dev_page${randomHex(11)}`, token: `oc_app_${randomHex(32)}`, dataDir: path.resolve(rest[1] ?? '') };
  const name = rest[2] ?? `Machine ${String.fromCharCode(65 + provisioned.devices.length)}`;
  d1([
    `INSERT INTO devices (id, owner_account_id, enrolled_by_account_id, name, kind, created_at) VALUES ('${device.id}', '${provisioned.accountId}', '${provisioned.accountId}', '${name.replace(/'/g, '')}', 'desktop', ${t})`,
    `INSERT INTO device_tokens (token_hash, device_id, created_at) VALUES ('${hex(device.token)}', '${device.id}', ${t})`,
  ].join('; '));
  const profile = { id: provisioned.accountId, email: provisioned.email, emailVerified: true, pendingEmail: null, firstName: 'Page', lastName: null, avatarUrl: null, managed: null, createdAt: t };
  await fs.mkdir(device.dataDir, { recursive: true });
  await fs.writeFile(path.join(device.dataDir, 'openchamber-account.json'), JSON.stringify({
    version: 1,
    accounts: [{ apiUrl: API, accountId: provisioned.accountId, deviceId: device.id, siteUrl: SITE, token: device.token, profile, avatar: null, installId: null, signedInAt: Date.now(), checkedAt: Date.now() }],
    pendingRevocations: [],
  }), { mode: 0o600 });
  await fs.writeFile(file, JSON.stringify({ ...provisioned, devices: [...provisioned.devices, device] }));
  console.log(JSON.stringify(device));
} else if (command === 'revoke' || command === 'delete' || command === 'reset' || command === 'approve') {
  const provisioned = provisionedSchema.parse(JSON.parse(await fs.readFile(rest[0] ?? '', 'utf8')));
  d1(`UPDATE account_sessions SET authenticated_at = ${Math.floor(Date.now() / 1000)} WHERE token_hash = '${hex(provisioned.session)}'`);
  const response = command === 'revoke'
    ? await siteCall(provisioned, 'DELETE', `/v1/devices/${provisioned.devices[Number(rest[1])]?.id}`)
    : command === 'reset'
      ? await siteCall(provisioned, 'POST', '/v1/keys/reset')
      : command === 'approve'
        ? await siteCall(provisioned, 'POST', '/v1/auth/device/approve', { userCode: rest[1] ?? '', decision: 'approve' })
      : await siteCall(provisioned, 'DELETE', '/v1/account', { confirmEmail: provisioned.email });
  console.log(command, response.status, await response.text());
} else {
  throw new Error('Commands: create <dataDir>..., revoke <account.json> <index>, reset <account.json>, delete <account.json>');
}
