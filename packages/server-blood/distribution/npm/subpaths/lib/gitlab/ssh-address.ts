import { ownedOriginInstance } from '../source-control/origin-instance.js';
import { normalizeSshUrl, ownedSshInstance } from '../source-control/ssh-url.js';
import { gitlabDescriptor } from './descriptor.js';
import { resolveGitLabProjectsFromDirectory } from './repo.js';
type Api = typeof import('../../../contracts/lib/gitlab/ssh-address.js');
const addresses = new WeakMap<object, string | null>();
export const rememberSessionSshUrl: Api['rememberSessionSshUrl'] = (session, url) => {
  addresses.set(session, url ?? null);
  return session;
};
export const projectResolverFor: Api['projectResolverFor'] = (session, resolve = resolveGitLabProjectsFromDirectory) =>
  (directory, instance, remote, deps) => resolve(directory, instance, remote, { ...deps, sshUrl: addresses.get(session) ?? null });
export const gitlabSshAddressAuth: Api['gitlabSshAddressAuth'] = store => Object.freeze<ReturnType<Api['gitlabSshAddressAuth']>>({
  readSshUrl: async ({ instance }) => (await store.readInstance(instance)).sshUrl ?? null,
  listSshHosts: async () => Object.entries(await store.listSshUrls()).map(([instance, sshUrl]) => ({ instance, sshUrl })),
  async setSshUrl({ instance, sshUrl }) {
    let url;
    try { url = normalizeSshUrl(sshUrl, { label: gitlabDescriptor.label }); }
    catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid SSH URL';
      throw Object.assign(new Error(message), { sourceControlResponse: { status: 400, body: { error: message, code: 'INVALID_SSH_URL' } } });
    }
    await store.setSshUrl(instance, url);
    return { sshUrl: url };
  },
  ownsHost: input => ownedOriginInstance(input) ?? ownedSshInstance(input),
});
