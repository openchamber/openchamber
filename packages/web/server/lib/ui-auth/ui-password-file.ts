import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isString } from '../shared/object-guards.js';

export interface StartupUiPasswordOptions {
  uiPassword?: string | null | undefined;
  uiPasswordFile?: string | undefined;
}

export async function resolveStartupUiPassword(
  { uiPassword, uiPasswordFile }: StartupUiPasswordOptions,
  envPassword: string | undefined,
): Promise<string | null> {
  if (uiPasswordFile === undefined) return isString(uiPassword) ? uiPassword : envPassword ?? null;
  if (!uiPasswordFile.trim()) {
    throw new Error('OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.');
  }

  let password: string;
  try {
    const file = await open(uiPasswordFile, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    try {
      if (!(await file.stat()).isFile()) throw new Error('Expected a regular file.');
      password = (await file.readFile('utf8')).trim();
    } finally {
      await file.close();
    }
  } catch {
    throw new Error('OPENCHAMBER_UI_PASSWORD_FILE must name a readable password file.');
  }

  if (!password) {
    throw new Error('OPENCHAMBER_UI_PASSWORD_FILE contains a blank password.');
  }
  return password;
}
