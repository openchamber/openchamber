import { binding } from '../../../native.js';
import { getRemoteUrl } from '../../git/index.js';
import { sshHostNameOf, sshUserOf } from '../../git/ssh-host-alias.js';
import { isTrustedGitHubHostOrStored } from '../host-trust.js';
import { isGitHubSshUser } from '../api-host.js';
import { sameRepositoryName } from '../mappers.js';

type API = typeof import('../../../../contracts/lib/github/repo/index.js');
const deps = { getRemoteUrl, sshHostNameOf, sshUserOf, isTrustedGitHubHostOrStored, isGitHubSshUser, sameRepositoryName };
export const parseGitHubRemoteUrl = binding<(wire: typeof deps) => API['parseGitHubRemoteUrl']>('github.remoteParser')(deps);
export const resolveGitHubRepoFromDirectory = binding<(wire: typeof deps) => API['resolveGitHubRepoFromDirectory']>('github.remoteResolver')(deps);
export const canonicalRepository = binding<(wire: typeof deps) => API['canonicalRepository']>('github.canonicalReader')(deps);
