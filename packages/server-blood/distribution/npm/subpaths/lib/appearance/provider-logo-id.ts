import { z } from 'zod';
import { binding } from '../../native.js';

export const providerLogoId = z.string().trim().min(1).max(128);
type Action = 'logo' | 'auth' | 'removal-check';

function decode(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

const matches = binding<(path: string, action: Action, decoder: typeof decode, schema: typeof providerLogoId) => boolean>('http.providerAction');
export const matchesProviderAction = (path: string, action: Action) => matches(path, action, decode, providerLogoId);
export const isProviderLogoWrite = (method: string, path: string) =>
  (method === 'PUT' || method === 'DELETE') && matchesProviderAction(path, 'logo');
