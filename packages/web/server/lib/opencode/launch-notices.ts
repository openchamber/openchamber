import { describeInotifyShortage, findInotifyShortage } from '../inotify.js';
import type { InotifyShortage } from '../inotify.js';
import type { ProcessEnvironment } from '../environment/variables.js';
import { activeOpenCodeProxy, setActiveOpenCodeProxy } from './managed-proxy-env.js';

let watchShortage: InotifyShortage | null = null;
let launch = 0;

const isOn = (value: string | undefined) => value === '1' || value?.toLowerCase() === 'true';

const forgetWatchShortage = () => {
  launch += 1;
  watchShortage = null;
};

export const openCodeLaunchNotices = (external: boolean) => external
  ? { openCodeProxy: null, openCodeWatchShortage: null }
  : { openCodeProxy: activeOpenCodeProxy(), openCodeWatchShortage: watchShortage };

export const forgetOpenCodeLaunchNotices = () => {
  setActiveOpenCodeProxy(null);
  forgetWatchShortage();
};

export const checkOpenCodeFileWatching = async (
  env: ProcessEnvironment,
  wrapperType: string | null,
  findShortage: typeof findInotifyShortage = findInotifyShortage,
): Promise<ProcessEnvironment> => {
  forgetWatchShortage();
  if (isOn(env.OPENCODE_FILEWATCHER_DISABLE ?? env.OPENCODE_DISABLE_FILEWATCHER ?? env.OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER)) return {};
  const current = launch;
  const checked = findShortage().then((shortage): ProcessEnvironment => {
    if (!shortage) return {};
    if (current === launch) watchShortage = shortage;
    console.warn(`[OpenCode] Live updates of branches, settings and skills are off: ${describeInotifyShortage(shortage)}.`);
    return { OPENCODE_FILEWATCHER_DISABLE: '1' };
  });
  return wrapperType === 'bundled-server' ? {} : checked;
};
