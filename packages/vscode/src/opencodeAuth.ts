import { openCodeCredentialSource as fromConnection, type CredentialSource } from '../../host-shared/lib/opencode/auth.js';
import { checkOpenCodeDirectoryTrust, openCodeTrust, type OpenCodeTrustGuard } from './opencodeTrust';
import type { CredentialCreateInput, CredentialEntry, CredentialOAuth } from '@opencode/client';

export {
  configureOpenCodeCredentials,
  getProviderAuth,
  readOpenCodeCredentials,
} from '../../host-shared/lib/opencode/auth.js';

type OAuthCreateInput = Omit<CredentialCreateInput, 'value'> & {
  value: Omit<Extract<CredentialCreateInput['value'], { type: 'oauth' }>, 'metadata'> & { metadata?: NonNullable<CredentialOAuth['metadata']> | undefined };
};
type OAuthEntry = CredentialEntry & { value: CredentialOAuth };

export const openCodeCredentialSource = (
  manager: {
    getApiUrl(): string | null;
    getOpenCodeAuthHeaders(): Record<string, string>;
    getManagedLaunchEnvironment(): NodeJS.ProcessEnv | null;
    getWorkingDirectory(): string;
  },
  trust: OpenCodeTrustGuard = openCodeTrust,
): CredentialSource => {
  const connected = (defaultDirectory: string | null = null): CredentialSource => {
    const apiUrl = manager.getApiUrl();
    if (!apiUrl) throw new Error('OpenCode API URL is not available');
    return fromConnection({
      buildOpenCodeUrl: () => apiUrl,
      getOpenCodeAuthHeaders: () => manager.getOpenCodeAuthHeaders(),
      getLaunchEnvironment: () => manager.getManagedLaunchEnvironment(),
      getDefaultDirectory: () => defaultDirectory,
    });
  };
  function create(input: OAuthCreateInput): Promise<OAuthEntry>;
  function create(input: CredentialCreateInput): Promise<CredentialEntry>;
  function create(input: CredentialCreateInput | OAuthCreateInput): Promise<CredentialEntry> {
    const write = connected().create;
    if (!write) throw new Error('This OpenCode connection cannot write a login');
    return write(input);
  }
  return {
    list: async () => connected().list(),
    create,
    remove: async (credentialID: string) => {
      const remove = connected().remove;
      if (!remove) throw new Error('This OpenCode connection cannot write a login');
      await remove(credentialID);
    },
    listEnvironmentKeys: async () => {
      const directory = manager.getWorkingDirectory() || null;
      if (directory && await checkOpenCodeDirectoryTrust(directory, { path: '/api/integration', trust })) {
        return {};
      }
      return connected(directory).listEnvironmentKeys?.() ?? {};
    },
    readUsageLimits: async () => {
      const directory = manager.getWorkingDirectory() || null;
      if (directory && await checkOpenCodeDirectoryTrust(directory, { path: '/api/experimental/usage/limits', trust })) {
        return null;
      }
      return connected(directory).readUsageLimits?.() ?? null;
    },
  };
};
