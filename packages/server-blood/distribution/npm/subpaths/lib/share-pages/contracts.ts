/// <reference types="node" preserve="true" />
export type JsonValue = null | boolean | number | string | JsonValue[] | {
  [key: string]: JsonValue;
};

export interface ShareStoreOptions {
  fsPromises: typeof import('node:fs/promises');
  path: typeof import('node:path');
  dataDir: string;
  now?: () => number;
}

export interface AccountPageKeys {
  status(): {
    accountId: string;
    keys: string;
  }[];
  pageIdentity(accountId: string): Promise<import('../../vendor/account-core/index.js').PageIdentity | null>;
  onChannel(listener: (accountId: string, message: {
    t: string;
    shareId?: string;
  }) => void): () => void;
}

export interface ShareRelaySettings {
  privateRelay?: {
    relayUrl?: string;
  } | null;
}
