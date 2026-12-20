import { z } from 'zod';
import type { FileTextEncoding } from './files-api';

export type FilesystemErrorReason =
  | 'os-permission'
  | 'already-exists'
  | 'not-found'
  | 'not-directory'
  | 'too-large'
  | 'outside-workspace'
  | 'invalid-response'
  | 'unencodable'
  | 'unknown-encoding'
  | 'encoding-changed'
  | 'interrupted'
  | 'no-space'
  | 'unsupported'
  | 'unknown';

export class FilesystemError extends Error {
  readonly reason: FilesystemErrorReason;
  readonly status?: number;
  readonly maxBytes?: number;
  readonly character?: string;
  readonly encoding?: FileTextEncoding;
  readonly receivedBytes?: number;
  readonly totalBytes?: number | null;

  constructor(message: string, options: {
    reason?: FilesystemErrorReason;
    status?: number;
    maxBytes?: number;
    character?: string;
    encoding?: FileTextEncoding;
    receivedBytes?: number;
    totalBytes?: number | null;
  } = {}) {
    super(message);
    this.name = 'FilesystemError';
    this.reason = options.reason ?? 'unknown';
    this.status = options.status;
    this.maxBytes = options.maxBytes;
    this.character = options.character;
    this.encoding = options.encoding;
    this.receivedBytes = options.receivedBytes;
    this.totalBytes = options.totalBytes;
  }
}

export const isFilesystemError = (error: unknown): error is FilesystemError => (
  error instanceof FilesystemError
  || Boolean(
    error
    && typeof error === 'object'
    && 'reason' in error
    && typeof error.reason === 'string'
  )
);

export const parseFilesystemErrorReason = (value: unknown): FilesystemErrorReason => {
  switch (value) {
    case 'os-permission':
    case 'already-exists':
    case 'not-found':
    case 'not-directory':
    case 'too-large':
    case 'outside-workspace':
    case 'invalid-response':
    case 'unencodable':
    case 'unknown-encoding':
    case 'encoding-changed':
      return value;
    default:
      return 'unknown';
  }
};

const messageCarrierSchema = z.object({ message: z.string() });

export const isFileMissingError = (error: unknown): boolean => {
  if (isFilesystemError(error) && error.reason === 'not-found') {
    return true;
  }
  const carrier = messageCarrierSchema.safeParse(error);
  const message = error instanceof Error ? error.message : carrier.success ? carrier.data.message : String(error ?? '');
  const normalized = message.toLowerCase();
  return normalized.includes('file not found')
    || normalized.includes('enoent')
    || normalized.includes('no such file')
    || normalized.includes('does not exist');
};
