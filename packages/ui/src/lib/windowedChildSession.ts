import { traitsOf } from '@/lib/locations/traits';
import type { Session } from '@/lib/opencode/model';

export const isWindowedChildSession = (session: Pick<Session, 'parentID' | 'directory'>): boolean => (
  Boolean(session.parentID) && traitsOf(session.directory).windowedChildren
);
