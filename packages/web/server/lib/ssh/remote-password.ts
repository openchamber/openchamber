import { isUiPasswordHash, parseUiPasswordHash } from '../ui-auth/ui-password-hash.js';

interface StoredRemoteSecret {
  enabled?: boolean;
  value?: string;
}

export interface RemoteOpenChamberPasswordConfig {
  auth?: {
    openchamberPassword?: StoredRemoteSecret;
    openchamberServerPassword?: StoredRemoteSecret;
  };
}

const storedSecretValue = (secret: StoredRemoteSecret | undefined): string | null => {
  if (!secret?.enabled || !secret.value) return null;
  const trimmed = secret.value.trim();
  return trimmed || null;
};

const parseConfiguredHash = (value: string | null): string | null => {
  if (value && isUiPasswordHash(value)) {
    parseUiPasswordHash(value);
  }
  return value;
};

export const configuredOpenChamberClientPassword = (instance: RemoteOpenChamberPasswordConfig): string | null => {
  const client = parseConfiguredHash(storedSecretValue(instance.auth?.openchamberPassword));
  const server = parseConfiguredHash(storedSecretValue(instance.auth?.openchamberServerPassword));
  if (client && !isUiPasswordHash(client)) return client;
  if (server && !isUiPasswordHash(server)) return server;
  if (isUiPasswordHash(client ?? '') || isUiPasswordHash(server ?? '')) {
    throw new Error('A hashed remote UI password cannot sign in. Enter the plaintext UI password; a salted hash configures the server.');
  }
  return null;
};

export const configuredOpenChamberServerPassword = (instance: RemoteOpenChamberPasswordConfig): string | null => {
  const server = parseConfiguredHash(storedSecretValue(instance.auth?.openchamberServerPassword));
  const configured = server ?? parseConfiguredHash(storedSecretValue(instance.auth?.openchamberPassword));
  if (configured && isUiPasswordHash(configured)) {
    configuredOpenChamberClientPassword(instance);
  }
  return configured;
};
