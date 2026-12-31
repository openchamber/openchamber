import { binding } from '../../native.js';
import { assignInjectedEnv } from '../injected-env.js';
import type * as API from '../../../contracts/lib/opencode/auth-state-runtime.js';
export type * from '../../../contracts/lib/opencode/auth-state-runtime.js';

const auth = binding<(api: API.OpenCodeAuthStateDependencies, mode: 'read' | 'set' | 'ensure',
  value?: string | boolean, source?: string, generate?: () => string, assign?: typeof assignInjectedEnv) => string | null>('core.serverAuth');
export const createOpenCodeAuthStateRuntime: typeof API.createOpenCodeAuthStateRuntime = api => {
  const generate = () => api.crypto.randomBytes(32).toString('base64url');
  return {
    setOpenCodeAuthState: (password, source) => auth(api, 'set', password, source, generate, assignInjectedEnv),
    getOpenCodeAuthHeaders() {
      const password = auth(api, 'read');
      return password ? { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` } : {};
    },
    isOpenCodeConnectionSecure: () => auth(api, 'read') !== null,
    ensureLocalOpenCodeServerPassword: async ({ rotateManaged = false } = {}) =>
      auth(api, 'ensure', rotateManaged, undefined, generate, assignInjectedEnv),
  };
};
