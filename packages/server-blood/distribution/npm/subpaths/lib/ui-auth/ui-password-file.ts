import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/ui-auth/ui-password-file.js';
export type { StartupUiPasswordOptions } from '../../../contracts/lib/ui-auth/ui-password-file.js';

async function read(path: string) {
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try { return (await file.stat()).isFile() ? (await file.readFile('utf8')).trim() : null; } finally { await file.close(); }
}
export const resolveStartupUiPassword: typeof API.resolveStartupUiPassword = async ({ uiPassword, uiPasswordFile: path }, envPassword) => {
  if (path === undefined) return isString(uiPassword) ? uiPassword : envPassword ?? null;
  const password = path.trim() ? await read(path).catch(() => null) : null;
  if (password === null) throw new Error('OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.');
  if (!password) throw new Error('OPENCHAMBER_UI_PASSWORD_FILE contains a blank password.');
  return password;
};
