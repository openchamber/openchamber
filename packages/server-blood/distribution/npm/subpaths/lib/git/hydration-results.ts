import { binding } from '../../native.js';
import { isGitString } from './input-guards.js';
import { normalizeDiscoveryEndpoint, resolveGitRelativeEndpoint } from './discovery-endpoint.js';
import { parseSubmoduleManifest } from './submodule-discovery.js';

type API = typeof import('../../../contracts/lib/git/hydration-results.js');
const scoped = binding<(path: string, prefix: string) => string>('git.scopedPath');
export const hydrationError = binding<API['hydrationError']>('git.hydrationError');
export const hydrationFailure = binding<API['hydrationFailure']>('git.hydrationFailure');
export const checkoutAuxiliaryOf = binding<API['checkoutAuxiliaryOf']>('git.auxiliary');
export const parseHydrationSubmodules: API['parseHydrationSubmodules'] = (input, prefix = '') => {
  try { return parseSubmoduleManifest(input); }
  catch (error) {
    if (error instanceof Error && 'submodulePath' in error && isGitString(error.submodulePath)) {
      error.submodulePath = scoped(error.submodulePath, prefix);
    }
    throw error;
  }
};
export const resolveHydrationSubmodule: API['resolveHydrationSubmodule'] = (entry, parent, prefix = '') => {
  normalizeDiscoveryEndpoint(parent, { ownRemote: true, trailingSlash: true });
  try { return resolveGitRelativeEndpoint(entry.url, parent, { trailingSlash: true }); }
  catch (error) {
    if (error != null) Object.assign(error, { code: 'INVALID_SUBMODULE_MANIFEST', submodulePath: scoped(entry.path, prefix) });
    throw error;
  }
};
export const withHydrationCleanup: API['withHydrationCleanup'] = async (work, cleanup) => {
  let cancelled = false;
  try { await work(); }
  catch (error) {
    cancelled = hydrationError(error).status === 'cancelled';
    throw error;
  } finally {
    await cleanup().catch(error => { if (!cancelled) throw error; });
  }
};
export const inspectForHydrationPlan: API['inspectForHydrationPlan'] = async (inspect, input, headSha) => {
  try { return { inspection: await inspect(input) }; }
  catch (error) {
    const preparedHydrationFailure = hydrationFailure(error);
    if (!preparedHydrationFailure.submodules.length) throw error;
    return { inspection: { headSha, requirements: [], transfers: [], sourceRequired: false }, preparedHydrationFailure };
  }
};
export const withDerivedFromRemote: API['withDerivedFromRemote'] = (target, derivedFromRemote) =>
  derivedFromRemote ? Object.assign(target, { derivedFromRemote }) : target;
