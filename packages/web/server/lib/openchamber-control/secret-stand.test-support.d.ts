import type { RequestListener } from 'node:http';

export const createSecretStand: () => Promise<{
  app: RequestListener;
  requests: {
    request: (input: { label: string; reason: string }, call: { sessionId: string; callId: string; directory: string }) => Promise<{ answer: { status: string } }>;
  };
  directory: string;
  waitForCard: () => Promise<void>;
}>;
