import type { DeviceKeys } from '@openchamber/account-core';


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
  cancelled?: boolean | undefined;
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
