import { stripAppImageArgv0Leak, stripAppImageLauncherEnv } from '../inherited-env.js';
import { stripUiPasswordEnv } from '../ui-auth/password-env.js';

export function terminalChildEnv(inheritedEnv: NodeJS.ProcessEnv, lightTheme: boolean): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...inheritedEnv, TERM: 'xterm-256color', COLORTERM: 'truecolor', COLORFGBG: lightTheme ? '0;15' : '15;0' };
  delete env.NODE_CHANNEL_FD;
  stripUiPasswordEnv(env);
  delete env.BASH_XTRACEFD; delete env.BASH_ENV; delete env.ENV; delete env.ELECTRON_RUN_AS_NODE;
  stripAppImageArgv0Leak(env);
  stripAppImageLauncherEnv(env);
  return env;
}
