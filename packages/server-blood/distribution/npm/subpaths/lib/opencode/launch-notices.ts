import { binding } from '../../native.js';
import { describeInotifyShortage, findInotifyShortage, type InotifyShortage } from '../inotify.js';
import { activeOpenCodeProxy, setActiveOpenCodeProxy } from './managed-proxy-env.js';
import type * as API from '../../../contracts/lib/opencode/launch-notices.js';

type Check = typeof API.checkOpenCodeFileWatching;
const disabled = binding<(env: Parameters<Check>[0]) => boolean>('core.watchDisabled');
const notice = (shortage?: InotifyShortage) => ({ shortage: shortage ?? null });
let current = notice();
export const openCodeLaunchNotices: typeof API.openCodeLaunchNotices = external => ({
  openCodeProxy: external ? null : activeOpenCodeProxy(),
  openCodeWatchShortage: external ? null : current.shortage,
});
export const forgetOpenCodeLaunchNotices = () => {
  setActiveOpenCodeProxy(null);
  current = notice();
};
export const checkOpenCodeFileWatching: Check = async (env, wrapper, find = findInotifyShortage) => {
  current = notice();
  if (disabled(env)) return {};
  const launch = current;
  const result = find().then<Awaited<ReturnType<Check>>>(shortage => {
    if (!shortage) return {};
    launch.shortage = shortage;
    console.warn(`[OpenCode] Live updates of branches, settings and skills are off: ${describeInotifyShortage(shortage)}.`);
    return { OPENCODE_FILEWATCHER_DISABLE: '1' };
  });
  return wrapper === 'bundled-server' ? {} : result;
};
