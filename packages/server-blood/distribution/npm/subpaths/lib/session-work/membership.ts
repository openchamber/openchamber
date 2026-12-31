import path from 'node:path';
import { binding } from '../../native.js';
import { sessionParentId } from '../session-lineage.js';
import { isPinnedMetadata, readWork } from './state.js';
import type { createWorkMembership as Create, WorkSession } from '../../../contracts/lib/session-work/membership.js';

type Session = WorkSession | null | undefined;
type Mode = 'classify' | 'eligible' | 'active' | 'suggested';
const member = binding<(session: Session, mode: Mode, parent: typeof sessionParentId, chat: ReturnType<typeof Create>['isChatDirectory'],
  pinned: boolean, readPin: typeof isPinnedMetadata, work: typeof readWork) => boolean>('core.workMember');
export const createWorkMembership: typeof Create = ({ chatRoots = [] } = {}) => {
  const roots = chatRoots.filter(Boolean).map(root => path.resolve(root));
  function isChatDirectory(directory?: string | null) {
    if (!directory) return false;
    const candidate = path.resolve(directory);
    return roots.some(root => candidate === root || candidate.startsWith(root + path.sep));
  }
  const test = (session: Session, mode: Mode, pinned = false) => member(session, mode, sessionParentId, isChatDirectory, pinned, isPinnedMetadata, readWork);
  return {
    isChatDirectory,
    canBeInWork: session => test(session, 'eligible'),
    canClassify: session => test(session, 'classify'),
    isInWork: (session, pinned) => test(session, 'active', pinned),
    isDoneSuggested: (session, pinned) => test(session, 'suggested', pinned),
  };
};
