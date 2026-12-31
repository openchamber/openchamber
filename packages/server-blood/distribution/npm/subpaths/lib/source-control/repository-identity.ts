import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { binding } from '../../native.js';
import { getRepositoryRemoteUrls, resolveRepositoryGitPaths } from '../git/service.js';
import { readEffectiveGitTransportRevision } from '../git/transport-config.js';
import { fingerprintRemoteUrl, isDiskPathRemoteUrl, redactRemoteUrl } from './url-redaction.js';
import { resolveRepositoryFilesystemId } from './repository-id-storage.js';
import type { PrivateRepositoryIdentityResolverOptions } from '../../../contracts/lib/source-control/repository-identity.js';
export type * from '../../../contracts/lib/source-control/repository-identity.js';
type Api = typeof import('../../../contracts/lib/source-control/repository-identity.js');
type Resolve = Api['resolveRepositoryIdentity'];
const hooks = {
  order: (a: { name: string }, b: { name: string }) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  disk: isDiskPathRemoteUrl,
  hash: fingerprintRemoteUrl,
  redact: redactRemoteUrl,
  revision: (id: string, changes: unknown[]) => createHash('sha256').update('repository-config-v2\0')
    .update(id).update('\0').update(JSON.stringify(changes)).digest('base64url'),
};
const identity = binding<(remotes: Awaited<ReturnType<typeof getRepositoryRemoteUrls>>, id: string, bare: boolean,
  revision: string | undefined, callbacks: typeof hooks, privateUrls: boolean) => Awaited<ReturnType<Resolve>>>('forges.identity');
export const createRepositoryIdResolver: Api['createRepositoryIdResolver'] = ({
  fsImpl = fs, resolveGitPaths = resolveRepositoryGitPaths,
} = {}) => async directory => {
  const paths = await resolveGitPaths(directory);
  if (!paths.supported) return paths;
  const repositoryId = await resolveRepositoryFilesystemId(await fsImpl.realpath(paths.commonDirectory), { fsImpl });
  return { supported: true, bare: paths.bare, repositoryId, gitDirectory: await fsImpl.realpath(paths.gitDirectory) };
};
export const resolveRepositoryId = createRepositoryIdResolver();
function resolver(privateUrls: boolean, {
  fsImpl = fs, resolveGitPaths = resolveRepositoryGitPaths, getRepositoryRemotes = getRepositoryRemoteUrls,
  getTransportRevision = readEffectiveGitTransportRevision,
}: PrivateRepositoryIdentityResolverOptions): Resolve {
  return async (directory, planned) => {
    const paths = await resolveGitPaths(directory);
    if (!paths.supported) return paths;
    const id = await resolveRepositoryFilesystemId(await fsImpl.realpath(paths.commonDirectory), { fsImpl });
    const remotes = await getRepositoryRemotes(directory, planned);
    const revision = privateUrls ? await getTransportRevision(directory) : undefined;
    return identity(remotes, id, paths.bare, revision, hooks, privateUrls);
  };
}
export const createPrivateRepositoryIdentityResolver: Api['createPrivateRepositoryIdentityResolver'] = (options = {}) => {
  const read = resolver(true, options);
  return directory => read(directory);
};
export const resolveRepositoryIdentity = resolver(false, {});
export const resolvePrivateRepositoryIdentity = createPrivateRepositoryIdentityResolver();
