import type { LegacyAuthFile } from '../../host-shared/lib/opencode/auth.js';
import { findClaudeCredential, readClaudeCredentialContext, readOpenCodeCredential } from '../../host-shared/lib/quota/providers/claude/auth.js';
import { isLoopbackBindHost } from '../../host-shared/lib/security/bind-host.js';

const OPENCODE_LOGIN_ONLY = { configDir: null, error: null };

let readOpenCodeUrl: () => string | null = () => null;

export const configureClaudeLoginMachine = (read: typeof readOpenCodeUrl) => {
  readOpenCodeUrl = read;
};

export const findClaudeLogin = (auth: LegacyAuthFile) => {
  const url = readOpenCodeUrl();
  if (url !== null && !isLoopbackBindHost(new URL(url).hostname)) {
    return { credential: readOpenCodeCredential(auth), context: OPENCODE_LOGIN_ONLY };
  }
  const context = readClaudeCredentialContext();
  return { credential: findClaudeCredential(auth, context), context };
};
