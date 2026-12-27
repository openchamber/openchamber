import { admitSession } from './session-admission';
import { admitUnlistedSession } from './unlisted-session';

type SessionOpening = {
  sessionId: string;
  directory: string | null;
  activeDirectory: string | undefined;
  stillSelected: () => boolean;
  select: (directory: string) => void | Promise<void>;
};

let latest: Promise<void> | null = null;

export const openSessionOnceAdmitted = ({ sessionId, directory, activeDirectory, stillSelected, select }: SessionOpening): Promise<void> => {
  const opening = (async () => {
    const admitted = directory
      ? await admitSession(sessionId, directory, true, stillSelected)
      : await admitUnlistedSession(sessionId, { activeDirectory }, stillSelected);
    if (admitted && stillSelected()) return select(admitted);
  })().catch((error) => console.warn('[session-admission] Could not open the session:', error)).finally(() => {
    if (latest === opening) latest = null;
  });
  latest = opening;
  return opening;
};

export const waitForSessionOpening = async (): Promise<void> => {
  while (latest) await latest;
};
