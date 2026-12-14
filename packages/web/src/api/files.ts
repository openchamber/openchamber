import { downloadRuntimeFile } from './file-download';
import { createRuntimeFilesAPI } from './runtime-files';


type WebFilesAPIOptions = Omit<Parameters<typeof createRuntimeFilesAPI>[0], 'downloadRuntimeFile'>;

export const createWebFilesAPI = (options: WebFilesAPIOptions) => (
  createRuntimeFilesAPI({ ...options, downloadRuntimeFile })
);
