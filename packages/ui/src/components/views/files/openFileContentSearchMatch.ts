import type { FileContentSearchMatch, FilesAPI } from '@/lib/api/types';
import { toastContextFileOpenFailure, validateContextFileOpen } from '@/lib/contextFileOpenGuard';

type OpenContextFileAtLine = (
  directory: string,
  filePath: string,
  line: number,
  column?: number,
  options?: { preview?: boolean },
) => void;

export const openFileContentSearchMatch = async ({
  files,
  directory,
  panelDirectory = directory,
  match,
  preview,
  openContextFileAtLine,
  isStillInScope,
}: {
  files: FilesAPI;
  directory: string;
  panelDirectory?: string;
  match: FileContentSearchMatch;
  preview: boolean;
  openContextFileAtLine: OpenContextFileAtLine;
  isStillInScope?: () => boolean;
}): Promise<boolean> => {
  const validation = await validateContextFileOpen(files, match.path, { directory });
  if (!validation.ok) {
    toastContextFileOpenFailure(match.path, validation);
    return false;
  }
  if (isStillInScope && !isStillInScope()) return false;

  openContextFileAtLine(panelDirectory, match.path, match.line, match.column, { preview });
  return true;
};
