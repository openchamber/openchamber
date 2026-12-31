import { binding } from './native.js';
import type { Application, RequestHandler, Response } from './lib/shared/http-contracts.js';

export const mount = binding<(app: Application, handlers: Record<string, RequestHandler>, preview?: RegExp) => void>('fs.mount');
export const problem = binding<(res: Response, status: number, error: unknown, reason?: string) => Response>('fs.problem');
export const prune = binding<(grants: Map<string, { expiresAt: number }>, now: number, capacity: number) => number>('fs.prune');
interface FileFields {
  path?: unknown;
  paths?: unknown;
  oldPath?: unknown;
  newPath?: unknown;
  content?: unknown;
  encoding?: unknown;
  destinationPath?: unknown;
  remoteUrl?: unknown;
  gitIdentityId?: unknown;
  unverifiedConfirmed?: unknown;
  allowOutsideWorkspace?: unknown;
  commands?: unknown;
  cwd?: unknown;
  background?: unknown;
  status?: unknown;
  code?: unknown;
  message?: unknown;
  uploadTooLarge?: unknown;
}
function hasFields(value: unknown): value is FileFields {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}
export function field(value: unknown, key: keyof FileFields) {
  return hasFields(value) ? value[key] : undefined;
}
export function text(value: unknown) { return typeof value === 'string' ? value : ''; }
