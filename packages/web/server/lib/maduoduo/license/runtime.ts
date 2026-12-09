import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { z } from 'zod';

import { asNonEmptyString } from '../../shared/object-guards.js';

export type LicenseState = 'valid' | 'invalid' | 'expired' | 'missing' | 'unavailable';

export interface LicenseStatus {
  state: LicenseState;
  code?: string | null;
  expiresAt?: string | null;
}

export type LicensorRunResult = {
  ok: boolean;
  status: number | null;
  stdout: string;
  stderr: string;
  unavailable?: boolean;
};

export type LicensorRunner = (args: string[], input?: string) => LicensorRunResult;

const LICENSOR_OPERATION_TIMEOUT_MS = 60_000;
const MAX_LICENSE_BYTES = 2 * 1024 * 1024;
const SUPPORTED_LICENSE_EXTENSIONS = ['.license', '.lic', '.txt'];

const licensorStatusSchema = z.object({
  valid: z.boolean().nullish(),
  code: z.string().nullish(),
  expiresAt: z.string().nullish(),
  expires_at: z.string().nullish(),
  expireAt: z.string().nullish(),
  expiry: z.string().nullish(),
}).loose();

const licensorImportSchema = z.object({
  valid: z.boolean().nullish(),
  code: z.string().nullish(),
  message: z.string().nullish(),
}).loose();

const localDate = (now: number) => new Intl.DateTimeFormat('en-CA').format(new Date(now));

export const createLicensorRunner = (resolveExecutable: () => string | undefined): LicensorRunner => (
  args,
  input,
) => {
  const executable = resolveExecutable();
  if (!executable || !fs.existsSync(executable)) {
    return { ok: false, status: null, stdout: '', stderr: 'licensor-client not found', unavailable: true };
  }
  const result = spawnSync(executable, args, {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    timeout: LICENSOR_OPERATION_TIMEOUT_MS,
    windowsHide: true,
  });
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: String(result.stdout || '').trim(),
    stderr: String(result.stderr || '').trim(),
  };
};

interface LicenseClientRuntimeOptions {
  executablePath?: string | undefined;
  product?: string | undefined;
  run?: LicensorRunner | undefined;
  now?: (() => number) | undefined;
}

export const createLicenseClientRuntime = ({
  executablePath,
  product = 'maduoduo',
  run,
  now = Date.now,
}: LicenseClientRuntimeOptions) => {
  const resolveExecutable = () => executablePath || process.env.MADUODUO_LICENSOR_CLIENT;
  const runLicensor = run ?? createLicensorRunner(resolveExecutable);

  let cachedValidStatus: LicenseStatus | null = null;
  let cachedValidStatusDate: string | null = null;

  const status = ({ force = false }: { force?: boolean } = {}): LicenseStatus => {
    const timestamp = now();
    const currentDate = localDate(timestamp);
    if (!force && cachedValidStatus && cachedValidStatusDate === currentDate) {
      const expiresAt = cachedValidStatus.expiresAt;
      if (!expiresAt || new Date(expiresAt).getTime() > timestamp) return cachedValidStatus;
      cachedValidStatus = null;
      cachedValidStatusDate = null;
    }

    const result = runLicensor(['status', '--product', product]);
    if (result.unavailable) return { state: 'unavailable' };
    if (!result.stdout || result.stdout === 'null') return { state: 'missing' };

    try {
      const parsed = licensorStatusSchema.safeParse(JSON.parse(result.stdout));
      if (!parsed.success) return { state: 'missing' };
      const payload = parsed.data;
      const expiresAt = asNonEmptyString(payload.expiresAt)
        ?? asNonEmptyString(payload.expires_at)
        ?? asNonEmptyString(payload.expireAt)
        ?? asNonEmptyString(payload.expiry);
      if (payload.valid === false) {
        if (payload.code === 'NO_LICENSE') return { state: 'missing' };
        if (payload.code === 'EXPIRED' || payload.code === 'LICENSE_EXPIRED') {
          return { state: 'expired', code: payload.code, expiresAt };
        }
        return { state: 'invalid', code: payload.code ?? null, expiresAt };
      }
      if (expiresAt && new Date(expiresAt).getTime() <= timestamp) {
        return { state: 'expired', expiresAt };
      }
      const nextStatus: LicenseStatus = {
        state: payload.valid === true ? 'valid' : 'invalid',
        expiresAt,
      };
      if (nextStatus.state === 'valid') {
        cachedValidStatus = nextStatus;
        cachedValidStatusDate = currentDate;
      }
      return nextStatus;
    } catch {
      return { state: result.ok ? 'valid' : 'invalid' };
    }
  };

  const importLicenseContent = (license: string, fileName = 'license.license'): LicenseStatus => {
    const extension = path.extname(fileName).toLowerCase();
    if (!SUPPORTED_LICENSE_EXTENSIONS.includes(extension)) {
      throw new Error('Only .LICENSE, .LIC and .TXT license files are supported');
    }
    if (!license.trim()) throw new Error('License file is empty');
    if (Buffer.byteLength(license, 'utf8') > MAX_LICENSE_BYTES) throw new Error('License file is too large');

    const result = runLicensor(['import', license.trim()]);
    if (!result.ok) throw new Error(result.stderr || 'Failed to import license');
    try {
      const parsed = licensorImportSchema.safeParse(JSON.parse(result.stdout));
      if (parsed.success && parsed.data.valid === false) {
        throw new Error(asNonEmptyString(parsed.data.message) ?? asNonEmptyString(parsed.data.code) ?? 'Failed to import license');
      }
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error('Invalid licensor-client import response');
      throw error;
    }

    const importedStatus = status({ force: true });
    if (importedStatus.state !== 'valid') {
      throw new Error(importedStatus.code ?? 'License verification failed');
    }
    return importedStatus;
  };

  return {
    getStatus: status,
    getFingerprint: () => {
      const result = runLicensor(['fingerprint', '--product', product]);
      if (!result.ok) throw new Error(result.stderr || 'Failed to get machine fingerprint');
      if (!result.stdout) throw new Error('Failed to get machine fingerprint');
      return result.stdout;
    },
    importLicense: (filePath: string) => {
      if (!filePath || !fs.existsSync(filePath)) throw new Error('License file not found');
      return importLicenseContent(fs.readFileSync(filePath, 'utf8'), path.basename(filePath));
    },
    importLicenseContent,
  };
};
