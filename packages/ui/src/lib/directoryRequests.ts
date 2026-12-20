import { normalizePath } from '@/lib/pathNormalization';
import { getRuntimeKey } from '@/lib/runtime-switch';

const DIRECTORY_HEADER = 'x-opencode-directory';

let runtimeKey: string | null = null;
let requested = new Set<string>();

const currentRequested = (): Set<string> => {
  const key = getRuntimeKey();
  if (key !== runtimeKey) {
    runtimeKey = key;
    requested = new Set();
  }
  return requested;
};

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export const recordDirectoryRequest = (directory: string | null | undefined): void => {
  const normalized = normalizePath(directory);
  if (normalized) currentRequested().add(normalized);
};

export const recordRuntimeRequestDirectory = (headers: Headers): void => {
  const header = headers.get(DIRECTORY_HEADER);
  if (header) recordDirectoryRequest(decode(header));
};

export const wasDirectoryRequested = (directory: string): boolean => {
  const normalized = normalizePath(directory);
  return normalized !== null && currentRequested().has(normalized);
};
