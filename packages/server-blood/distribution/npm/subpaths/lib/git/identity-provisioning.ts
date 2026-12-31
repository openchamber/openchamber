import { binding } from '../../native.js';
import { isString } from '../shared/guards.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import type { AccountProvisioningInput, GitIdentityProvisioningOptions, ProvisioningProfile } from '../../../contracts/lib/git/identity-provisioning.js';
export type * from '../../../contracts/lib/git/identity-provisioning.js';
type Factory = typeof import('../../../contracts/lib/git/identity-provisioning.js').createGitIdentityProvisioning;
type Descriptor = NonNullable<ReturnType<NonNullable<GitIdentityProvisioningOptions['describeProvider']>>>;
const matches = binding<(profile: ProvisioningProfile, account: AccountProvisioningInput['account'], email?: string) => boolean>('git.provisionMatches');
const signature = binding<(user: AccountProvisioningInput['user'], provider: Descriptor) =>
  { login: string; userName: string; userEmail: string }>('git.provisionSignature');
const label = binding<(profiles: ProvisioningProfile[], login: string, provider: string, host: string) => string>('git.provisionLabel');
function host(instance: string) {
  const raw = instance.trim();
  try { return new URL(raw.includes('://') ? raw : `https://${raw}`).host; }
  catch { return raw; }
}
export const createGitIdentityProvisioning: Factory = ({
  store, describeProvider = sourceControlProviderDescriptors.get, now = Date.now, randomId = () => Math.random().toString(36).slice(2, 9),
}) => {
  if (![store?.getProfiles, store?.createProfile, store?.updateProfile].every(fn => fn instanceof Function)) {
    throw new TypeError('Git identity provisioning dependencies are invalid');
  }
  const operations: ReturnType<Factory> = {
    ensureAccountIdentity({ account, user }) {
      if (!account?.provider || !isString(account.instance) || !account.instance.trim() || !isString(account.accountId) || !account.accountId.trim()) return null;
      const provider = describeProvider(account.provider);
      if (!provider) return null;
      const profiles = store.getProfiles();
      const existing = profiles.find(profile => matches(profile, account));
      if (existing) return existing;
      const { login, userName, userEmail } = signature(user, provider);
      const previous = userEmail && profiles.find(profile => matches(profile, account, userEmail));
      if (previous) return store.updateProfile(previous.id, { ...previous, account });
      if (!userName || !userEmail) return null;
      return store.createProfile({ id: `identity-${now()}-${randomId()}`, name: label(profiles, login, provider.label, host(account.instance)),
        userName, userEmail, account, transport: 'account', color: 'keyword', icon: provider.iconId });
    },
    backfillAccountIdentities(accounts) {
      for (const account of accounts ?? []) {
        try { operations.ensureAccountIdentity(account); }
        catch { continue; }
      }
    },
    repointAccountIdentities({ from, to }) {
      if (from.provider !== to.provider || from.instance !== to.instance || from.accountId === to.accountId) return [];
      return store.getProfiles().filter(profile => matches(profile, from)).map(profile => store.updateProfile(profile.id, { ...profile, account: to }));
    },
  };
  return Object.freeze(operations);
};
