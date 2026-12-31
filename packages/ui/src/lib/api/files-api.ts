import type { DirectoryListResult, FileContentSearchOutcome, FileContentSearchQuery, FileSearchQuery, FileSearchResult } from './types';

interface ListDirectoryOptions {
  directory?: string;
  respectGitignore?: boolean;
}

export interface FileReadOptions {
  allowOutsideWorkspace?: boolean;
  outsideFileGrant?: string;
  optional?: boolean;
  directory?: string;
  fresh?: boolean;
}

export interface FileDownloadProgress {
  receivedBytes: number;
  totalBytes: number | null;
}

export interface FileDownloadTransfer {
  signal?: AbortSignal;
  onProgress?: (progress: FileDownloadProgress) => void;
  beforeTransfer?: () => Promise<void>;
  onCommitStart?: () => void;
}

export type FileDownloadResult =
  | { status: 'saved'; path?: string; bytes: number }
  | { status: 'delegated' }
  | { status: 'canceled' };

export type FileTextEncoding = 'utf-8' | 'windows-1252' | 'unknown';

export type TextFileReadResult = { content: string; path: string; encoding?: FileTextEncoding };

export type FileManager = 'finder' | 'explorer' | 'other';

export const FILE_TEXT_ENCODING_LABELS = {
  'utf-8': 'UTF-8',
  'windows-1252': 'Windows-1252',
  unknown: '',
} satisfies Record<FileTextEncoding, string>;

export const parseFileTextEncoding = (value: string | null): FileTextEncoding | undefined => (
  value === 'utf-8' || value === 'windows-1252' || value === 'unknown' ? value : undefined
);

export interface FilesAPI {
  listDirectory(path: string, options?: ListDirectoryOptions): Promise<DirectoryListResult>;
  search(payload: FileSearchQuery): Promise<FileSearchResult[]>;
  searchContents?(payload: FileContentSearchQuery): Promise<FileContentSearchOutcome>;
  createDirectory(path: string): Promise<{ success: boolean; path: string }>;
  statFile?(path: string, options?: FileReadOptions): Promise<{ path: string; isFile: boolean; size: number; mtimeMs?: number }>;
  readFile?(path: string, options?: FileReadOptions): Promise<TextFileReadResult>;
  readFileBinary?(path: string, options?: FileReadOptions): Promise<{ dataUrl: string; path: string }>;
  writeFile?(path: string, content: string, options?: { encoding?: FileTextEncoding; directory?: string }): Promise<{ success: boolean; path: string }>;
  createFile?(path: string): Promise<{ success: boolean; path: string }>;
  uploadFile?(path: string, file: Blob, options?: { overwrite?: boolean; directory?: string }): Promise<{ success: boolean; path: string }>;
  delete?(path: string): Promise<{ success: boolean }>;
  rename?(oldPath: string, newPath: string): Promise<{ success: boolean; path: string }>;
  revealPath?(path: string): Promise<{ success: boolean }>;
  getFileManager?(signal: AbortSignal): Promise<FileManager | null>;
  downloadFile?(path: string, options?: FileReadOptions, transfer?: FileDownloadTransfer): Promise<FileDownloadResult | void>;
}
