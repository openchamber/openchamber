import { asNonEmptyString } from '../shared/guards.js';
import type { SessionClient } from './opencode-client-contract.js';

export async function readSessionTitle(client: SessionClient, sessionID: string) {
  try {
    const session = await client.session.get({ sessionID });
    return asNonEmptyString(session?.title);
  } catch {
    return null;
  }
}

export async function readPromptOrigin(client: SessionClient, sessionID: string) {
  const title = await readSessionTitle(client, sessionID);
  return title ? { sessionID, title } : { sessionID };
}
