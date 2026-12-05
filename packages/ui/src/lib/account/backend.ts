import type { AccountMachine, ConnectGrantResult, MachineTarget } from './machines';
import type { AccountStatus, SignInState } from './status';

export type AccountRequestError =
  | { kind: 'unavailable' }
  | { kind: 'not_enabled' }
  | { kind: 'unreachable' }
  | { kind: 'failed'; message: string | null };

export interface AccountBackend {
  kind: 'server' | 'phone';
  load(): Promise<AccountStatus>;
  refresh(): Promise<AccountStatus>;
  startSignIn(input: { installId: string | null }): Promise<SignInState>;
  cancelSignIn(): Promise<void>;
  signOut(accountId: string): Promise<{ revoked: boolean }>;
  avatar(accountId: string): Promise<{ url: string; revoke: boolean } | null>;
  machines(accountId: string): Promise<AccountMachine[]>;
  connectGrant(accountId: string, target: MachineTarget): Promise<ConnectGrantResult>;
  wake(instanceId: string): Promise<boolean>;
  deviceIds?(): Promise<string[]>;
  registerPush?(device: { token: string; platform: 'ios' | 'android'; apnsEnv?: 'sandbox' | 'production' }): Promise<number | undefined>;
  unregisterPush?(): Promise<void>;
  subscribe(onChange: (status: AccountStatus, signedOutRemotely: string[]) => void, onStale: () => void): () => void;
}

export class AccountActionError extends Error {
  readonly reason: AccountRequestError;

  constructor(reason: AccountRequestError) {
    super(reason.kind);
    this.reason = reason;
  }
}
