import { binding } from '../../../native.js';
import { deleteQuotaCredential, readQuotaCredential, writeQuotaCredential } from './store.js';
import type { CredentialJson, ManagedCredential, ManagedCredentialProvider as Id, ManagedCredentialStatus } from './contracts.js';
import type * as Api from '../../../../contracts/lib/quota/credentials/providers.js';

type Normalizers = typeof Api.normalizers;
const normalize = binding<<P extends Id>(id: P, value: CredentialJson | undefined) => ReturnType<Normalizers[P]>>('quota.normalize');
const status = binding<(id: Id, value: ManagedCredential | null) => ManagedCredentialStatus>('quota.status');
export const normalizers: Normalizers = {
  cursor: value => normalize('cursor', value),
  'exe-dev': value => normalize('exe-dev', value),
  zenmux: value => normalize('zenmux', value),
};
export function readManagedCredential<P extends Id>(id: P): ReturnType<Normalizers[P]> | null;
export function readManagedCredential(id: Id) {
  return readQuotaCredential<ManagedCredential | null>(id, normalizers[id]);
}
export const getManagedCredentialStatus = (id: Id) => status(id, readManagedCredential(id));
export function writeManagedCredential(id: Id, value: CredentialJson | undefined) {
  const credential = normalizers[id](value);
  if (!credential) throw new Error('Invalid credential');
  writeQuotaCredential(id, credential);
  return getManagedCredentialStatus(id);
}
export const deleteManagedCredential = (id: Id) => deleteQuotaCredential(id);
