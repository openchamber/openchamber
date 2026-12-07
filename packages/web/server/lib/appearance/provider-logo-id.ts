import { z } from 'zod';

export const providerLogoId = z.string().trim().min(1).max(128);

export function matchesProviderAction(pathname: string, action: 'logo' | 'auth' | 'removal-check') {
  const parts = /^\/api\/provider\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (parts?.[2] !== action) return false;
  const segment = parts[1];
  if (!segment) return false;
  try {
    const id = decodeURIComponent(segment);
    return !/[\\/]/.test(id) && id !== '.' && id !== '..' && providerLogoId.safeParse(id).success;
  } catch { return false; }
}

export const isProviderLogoWrite = (method: string, pathname: string) =>
  (method === 'PUT' || method === 'DELETE') && matchesProviderAction(pathname, 'logo');
