import { binding } from '../../native.js';
import type { createWaitingPageAnnouncer as Create, WaitingPageAnnouncement } from '../../../contracts/lib/opencode/waiting-page-announcer.js';

const announce = binding<(options: Parameters<typeof Create>[0], change: WaitingPageAnnouncement) => void>('core.catalogPage');
export const createWaitingPageAnnouncer: typeof Create = ({ trackWaitingPage, broadcast, push, toExtensions }) => {
  const callbacks = { trackWaitingPage, broadcast, push, toExtensions };
  return change => announce(callbacks, change);
};
