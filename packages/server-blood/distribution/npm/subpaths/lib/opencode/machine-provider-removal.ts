import { binding } from '../../native.js';
import { isEnterpriseMode } from '../enterprise-mode.js';
import { openCodeCredentials } from './auth.js';
import { checkProviderRemoval } from './providers.js';
import { getConfigSourcePaths, readConfigLayer, writeConfig } from './config-files.js';
import { readSectionEntry } from './config-v2.js';
import type * as API from '../../../contracts/lib/opencode/machine-provider-removal.js';

const services = { openCodeCredentials, isEnterpriseMode, checkProviderRemoval, getConfigSourcePaths, readConfigLayer, writeConfig, readSectionEntry };
const remove = binding<(runtime: typeof services, ...args: Parameters<typeof API.removeMachineProvider>) => ReturnType<typeof API.removeMachineProvider>>('models.remove');
export const removeMachineProvider: typeof API.removeMachineProvider = (id, directory, removeConfig, configPaths) =>
  remove(services, id, directory, removeConfig, configPaths);
