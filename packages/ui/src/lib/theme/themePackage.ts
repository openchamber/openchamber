import { z } from 'zod';
import { isDesktopLocalOriginActive } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { ThemeImportError } from './importErrors';

const THEME_PACKAGE_EXTENSION = '.octheme';
const MAX_THEME_PACKAGE_BYTES = 48 * 1024 * 1024;

type PackageInput = Blob | { url: string };

export interface ThemePackageSource {
  package: PackageInput;
  digest: string;
  replace: { id: string; revision: string } | null;
}

const errorBody = z.object({
  error: z.enum(['invalid', 'conflict', 'locked', 'changed', 'size', 'source', 'download', 'save']),
  name: z.string().optional(),
});

const inspection = z.object({
  theme: z.unknown(),
  digest: z.string().min(1),
  conflict: z.object({ id: z.string(), name: z.string(), locked: z.boolean(), revision: z.string() }).nullable(),
});

export const isThemePackageSource = <Definition extends object>(value: Definition | ThemePackageSource): value is ThemePackageSource => 'package' in value;

export const isThemePackageFile = (name: string): boolean => name.toLowerCase().endsWith(THEME_PACKAGE_EXTENSION);

const credentials = (): RequestCredentials => (isDesktopLocalOriginActive() ? 'omit' : 'include');

function postPackage(source: PackageInput, fields: Record<string, string>): Promise<Response> {
  if (source instanceof Blob) {
    if (source.size > MAX_THEME_PACKAGE_BYTES) throw new ThemeImportError('size');
    return runtimeFetch(`/api/config/themes/package?${new URLSearchParams(fields).toString()}`, {
      method: 'POST',
      credentials: credentials(),
      headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
      body: source,
    });
  }
  const url = fields.mode === 'inspect' ? source.url : source.url.replace(
    /^(https:\/\/api\.openchamber\.dev\/v1\/gallery\/themes\/[a-f0-9-]{36}\/)install\.octheme$/,
    '$1download.octheme',
  );
  return runtimeFetch('/api/config/themes/package/from-url', {
    method: 'POST',
    credentials: credentials(),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ url, ...fields }),
  });
}

export function sendThemePackage(request: ThemePackageSource): Promise<Response> {
  return postPackage(request.package, request.replace
    ? { digest: request.digest, replace: request.replace.id, revision: request.replace.revision }
    : { digest: request.digest });
}

export async function inspectThemePackage(source: PackageInput) {
  let response: Response;
  try {
    response = await postPackage(source, { mode: 'inspect' });
  } catch (error) {
    if (error instanceof ThemeImportError) throw error;
    throw new ThemeImportError('save');
  }
  if (!response.ok) throw await themePackageError(response);
  const parsed = inspection.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ThemeImportError('save');
  return parsed.data;
}

export async function themePackageError(response: Response): Promise<ThemeImportError> {
  const body = errorBody.safeParse(await response.json().catch(() => null));
  if (!body.success) return new ThemeImportError('save');
  return new ThemeImportError(body.data.error, body.data.name ?? null);
}

export async function downloadThemePackage(themeId: string): Promise<File> {
  const response = await runtimeFetch(`/api/config/themes/${encodeURIComponent(themeId)}/package`, { credentials: credentials() });
  if (!response.ok) throw new Error('export');
  return new File([await response.blob()], `${themeId}${THEME_PACKAGE_EXTENSION}`, { type: 'application/zip' });
}
