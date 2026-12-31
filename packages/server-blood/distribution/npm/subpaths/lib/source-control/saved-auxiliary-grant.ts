import { binding } from '../../native.js';
import { normalizeGitRemoteEndpoint, parseGitCredentialReference } from '../git/credential-resolver.js';
import { fingerprintRemoteUrl } from './url-redaction.js';
type Grant = typeof import('../../../contracts/lib/source-control/saved-auxiliary-grant.js');
export const credentialServesEndpoint: Grant['credentialServesEndpoint'] = (id, endpoint) => {
  try { return parseGitCredentialReference(id).transport === normalizeGitRemoteEndpoint(endpoint).protocol; }
  catch { return false; }
};
type Arguments = Parameters<Grant['savedAuxiliaryGrant']>;
const resolve = binding<(...args: [...Arguments, typeof fingerprintRemoteUrl, typeof credentialServesEndpoint, boolean]) =>
  ReturnType<Grant['savedAuxiliaryGrant']>>('forges.grant');
export const carriedOverAuxiliaryGrant: Grant['carriedOverAuxiliaryGrant'] = (entries, kind, endpoint, remote) =>
  resolve(entries, kind, endpoint, remote, fingerprintRemoteUrl, credentialServesEndpoint, false) ?? undefined;
export const savedAuxiliaryGrant: Grant['savedAuxiliaryGrant'] = (entries, kind, endpoint, remote) =>
  resolve(entries, kind, endpoint, remote, fingerprintRemoteUrl, credentialServesEndpoint, true);
