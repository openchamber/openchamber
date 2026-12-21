import { isFilesystemError } from '@/lib/api/files-errors';
import type { FilesAPI } from '@/lib/api/types';

type WorkspaceFileCreateResult = 'created' | 'conflict' | 'unsupported' | 'failed';

export const createWorkspaceFile = async (files: FilesAPI, path: string): Promise<WorkspaceFileCreateResult> => {
  if (!files.createFile) return 'unsupported';

  try {
    const result = await files.createFile(path);
    return result.success ? 'created' : 'failed';
  } catch (error) {
    if (!isFilesystemError(error)) return 'failed';
    if (error.reason === 'already-exists') return 'conflict';
    if (error.reason === 'unsupported') return 'unsupported';
    return 'failed';
  }
};
