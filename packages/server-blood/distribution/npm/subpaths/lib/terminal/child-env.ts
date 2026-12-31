import { stripAppImageArgv0Leak, stripAppImageLauncherEnv } from '../inherited-env.js';
import { stripUiPasswordEnv } from '../ui-auth/password-env.js';

export function terminalChildEnv(source: NodeJS.ProcessEnv, light: boolean) {
  const env: NodeJS.ProcessEnv = {
    ...source, TERM: 'xterm-256color', COLORTERM: 'truecolor', COLORFGBG: light ? '0;15' : '15;0',
  };
  for (const key of ['NODE_CHANNEL_FD', 'BASH_XTRACEFD', 'BASH_ENV', 'ENV', 'ELECTRON_RUN_AS_NODE']) {
    delete env[key];
  }
  stripUiPasswordEnv(env);
  stripAppImageArgv0Leak(env);
  stripAppImageLauncherEnv(env);
  return env;
}
