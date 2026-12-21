import { z } from 'zod';

interface CodexStoredLogin {
  access?: unknown;
  expires?: unknown;
}

const storedExpiry = z.coerce.number().positive();

const isAccessExpired = (login: CodexStoredLogin | null) => {
  const expires = storedExpiry.safeParse(login?.expires);
  return expires.success && expires.data <= Date.now();
};

export const codexUnauthorizedMessage = (login: CodexStoredLogin | null) => isAccessExpired(login)
  ? 'OpenAI access token expired. Send a Codex message to renew it, or sign in again.'
  : 'Session expired — please re-authenticate with OpenAI';
