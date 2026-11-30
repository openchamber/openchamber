import { asNonEmptyString } from '../shared/guards.js';
import type { SessionClient } from './opencode-client-contract.js';

export const readSessionTitle = async (client: SessionClient, sessionID: string) => {
  try {
    return asNonEmptyString((await client.session.get({ sessionID }))?.title);
  } catch {
    return null;
  }
};

export const readPromptOrigin = async (client: SessionClient, sessionID: string) => {
  const title = await readSessionTitle(client, sessionID);
  return title ? { sessionID, title } : { sessionID };
};
