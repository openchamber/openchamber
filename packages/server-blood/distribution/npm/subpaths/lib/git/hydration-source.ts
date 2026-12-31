import { binding } from '../../native.js';
type Resolve = typeof import('../../../contracts/lib/git/hydration-source.js').resolveHydrationSource;
const local = binding<(info: Awaited<ReturnType<Parameters<Resolve>[0]['inspect']>>) => boolean>('git.canHydrateLocal');
export const resolveHydrationSource: Resolve = async ({
  validateGitTransportContext, readConfiguredUrl, inspect, directory, parentRemoteName, repositoryAuthority,
}) => {
  try {
    const context = await validateGitTransportContext({
      directory, ...repositoryAuthority, remote: parentRemoteName, endpointKind: 'fetch',
    });
    return context.endpoint;
  } catch (error) {
    const url = (await readConfiguredUrl()).trim();
    if (!local(await inspect(url))) throw error;
    return url;
  }
};
