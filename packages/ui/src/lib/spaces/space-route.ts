
import { getRegisteredRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { isVSCodeBootstrapPresent } from '@/lib/vscodeBootstrap';

import { isSpaceDirectory } from '../locations/directoryKey';

export { isSpaceDirectory, spaceIdOfDirectory, spaceRootDirectory } from '../locations/directoryKey';

const isVSCodeRuntime = (): boolean => isVSCodeBootstrapPresent() || getRegisteredRuntimeAPIs()?.runtime?.isVSCode === true;

export const spaceDirectoryHeaders = (directory: string | null | undefined): Record<string, string> | null => {
  if (!directory || isVSCodeRuntime() || !isSpaceDirectory(directory)) return null;
  return { 'x-opencode-directory': encodeURIComponent(directory), 'x-opencode-directory-encoding': 'uri' };
};
