import { binding } from './native.js';
import type * as API from '../contracts/lib/projects/project-setup.js';

export const actionPlatformOf = binding<typeof API.actionPlatformOf>('core.actionPlatform');
export const isActionForPlatform = binding<typeof API.isActionForPlatform>('core.actionAllowed');
