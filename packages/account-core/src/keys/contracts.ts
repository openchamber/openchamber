import type { DeviceKeys } from '../device-keys.ts';


export type HeadPinRecord = { seq: number; digest: string };

export type KeyspaceRecord = {
  incarnation: string;
  generation: number;
  selfWrap: string;
  pin: HeadPinRecord;
};

export type PublishedCeremony = {
  type: 'setup' | 'restore' | 'rotate';
  keyspace: string;
  incarnation: string;
  generation: number;
  head: HeadPinRecord;
  selfWrap: string;
};

export type PendingEnrolment = {
  type: 'enrol';
  keyspace: string;
  enrolmentId: string;
  codeKey: string;
  code: string;
  expiresAt: number;
  secret?: string | undefined;
  challenge?: { nonce: string; deviceId: string; approverSignPub: string } | undefined;
  matchConfirmed?: boolean | undefined;
};

export type PendingCeremony = PublishedCeremony | PendingEnrolment;

export type AccountKeyState = {
  deviceId: string;
  keyspaces: Record<string, KeyspaceRecord>;
  pending: PendingCeremony | null;
};

export class KeysUnreadableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'KeysUnreadableError';
  }
}

export interface AccountKeyStore {
  deviceKeys(create: boolean): Promise<DeviceKeys | null>;
  read(): Promise<AccountKeyState | null>;
  write(state: AccountKeyState): Promise<void>;
  remove(): Promise<void>;
}

export interface StorageKeyAccess {
  readonly deviceId: string;
  readonly keyspace: string;
  readonly incarnation: string;
  currentGeneration(): number;
  dataKey(namespace: string, generation: number): Promise<CryptoKey>;
  objectIdKey(namespace: string): Promise<CryptoKey>;
  refresh(): Promise<void>;
}
