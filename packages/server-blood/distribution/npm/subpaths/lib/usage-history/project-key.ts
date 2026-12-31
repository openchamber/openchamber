import path from 'node:path';
import { binding } from '../../native.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import type { usageProjectKey as Key } from '../../../contracts/lib/usage-history/project-key.js';

export const GLOBAL_PROJECT_KEY = 'global';
export const CHATS_PROJECT_KEY = 'chats';
const key = binding<(...args: [...Parameters<typeof Key>, typeof path, typeof createProjectIdFromPath]) => string>('usage.project');
export const usageProjectKey: typeof Key = (project, roots, storage = id => id) => key(project, roots, storage, path, createProjectIdFromPath);
