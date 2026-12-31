import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { isVariableName } from './variables.js';
import type * as API from '../../../contracts/lib/environment/opencode-service-env.js';

const service = z.object({ env: z.record(z.string(), z.string()).optional() });
export const readOpenCodeServiceEnv: typeof API.readOpenCodeServiceEnv = dir => {
  try {
    const { env = {} } = service.parse(JSON.parse(readFileSync(join(dir, 'service.json'), 'utf8')));
    return Object.fromEntries(Object.entries(env).filter(([name]) => isVariableName(name)));
  } catch { return {}; }
};
