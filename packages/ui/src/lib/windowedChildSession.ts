import type { Session } from '@/lib/opencode/model';
import { isSpaceDirectory } from '@/lib/spaces/space-route';

export const isWindowedChildSession = (session: Pick<Session, 'parentID' | 'directory'>): boolean => (
  Boolean(session.parentID) && !isSpaceDirectory(session.directory)
);
