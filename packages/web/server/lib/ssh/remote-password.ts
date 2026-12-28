import { isUiPasswordHash } from '../ui-auth/ui-password-hash.js';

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

export const configuredOpenChamberClientPassword = (instance: RemoteOpenChamberPasswordConfig): string | null => {
  const client = storedSecretValue(instance.auth?.openchamberPassword);
  if (client && !isUiPasswordHash(client)) return client;
  const server = storedSecretValue(instance.auth?.openchamberServerPassword);
  if (server && !isUiPasswordHash(server)) return server;
  if (isUiPasswordHash(client ?? '') || isUiPasswordHash(server ?? '')) {
    throw new Error('A hashed remote UI password cannot sign in. Enter the plaintext UI password; a salted hash configures the server.');
  }
  return null;
};

export const configuredOpenChamberServerPassword = (instance: RemoteOpenChamberPasswordConfig): string | null => {
  const server = storedSecretValue(instance.auth?.openchamberServerPassword);
  const configured = server ?? storedSecretValue(instance.auth?.openchamberPassword);
  if (configured && isUiPasswordHash(configured)) {
    configuredOpenChamberClientPassword(instance);
  }
  return configured;
};
