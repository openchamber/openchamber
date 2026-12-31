import { fileURLToPath } from 'node:url';
import { binding } from '../../native.js';
import { helperShellCommand } from './helper-launch.js';
import type { SshKeySnapshot } from '../../../contracts/lib/git/credential-resolver.js';

const wrapper = fileURLToPath(new URL('./ssh-wrapper.js', import.meta.url));
const quote = binding<(arg: string) => string>('git.quote');
const blocked = binding<(key: string) => boolean>('git.envBlocked');
const entries = binding<(url: string, keys: readonly string[]) => [string, string][]>('git.configEntries');
const device = (os: NodeJS.Platform) => os === 'win32' ? 'NUL' : '/dev/null';

export function managedSshCommand(keyPath: string) {
  return `OPENCHAMBER_GIT_SSH_KEY=${quote(String(keyPath))} ${helperShellCommand(wrapper)}`;
}
export function managedEnvironment(source: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  const env = { ...source };
  for (const key of Object.keys(env)) {
    if (blocked(platform === 'win32' ? key.toUpperCase() : key)) delete env[key];
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_CONFIG_GLOBAL = device(platform);
  return env;
}
export const managedConfigKeysArgs = () => ['config', '--includes', '--name-only', '--get-regexp', '^(http|credential|url)\\.'];
export const isUrlRewriteKey = (key: string) => /^url\./i.test(key);
export function isolateManagedHome(env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  for (const key of Object.keys(env)) {
    if (/^(home|userprofile|xdg_config_home|homedrive|homepath)$/i.test(key)) delete env[key];
  }
  env.HOME = env.USERPROFILE = env.XDG_CONFIG_HOME = device(platform);
}
export async function managedTransferConfig(env: NodeJS.ProcessEnv, protocol: string, platform: NodeJS.Platform,
  readConfigKeys: (env: NodeJS.ProcessEnv) => Promise<string[]>) {
  env.GIT_ALLOW_PROTOCOL = protocol === 'http' ? 'https:http' : protocol === 'ssh' ? 'ssh' : 'https';
  if (protocol !== 'ssh') isolateManagedHome(env, platform);
  const configuredKeys = await readConfigKeys(env);
  if (configuredKeys.some(isUrlRewriteKey)) {
    throw Object.assign(new Error('This transport does not support repository URL rewrites'), {
      code: 'RUNTIME_UNSUPPORTED', status: 501,
    });
  }
  return { env, configuredKeys };
}
export function managedBaseConfigArgs(platform: NodeJS.Platform) {
  return ['protocol.ext.allow=never', 'core.askPass=', 'credential.helper=', 'http.followRedirects=false',
    `core.hooksPath=${device(platform)}`].flatMap(setting => ['-c', setting]);
}
export function managedHttpsConfigArgs(url: string, keys: readonly string[]) {
  return entries(url, keys).flatMap(([key, value]) => ['-c', `${key}=${value}`]);
}
export function managedHttpsConfigEnv(url: string, keys: readonly string[]) {
  const settings = entries(url, keys);
  const env: NodeJS.ProcessEnv = { GIT_CONFIG_COUNT: String(settings.length) };
  for (const [i, [key, value]] of settings.entries()) {
    env[`GIT_CONFIG_KEY_${i}`] = key;
    env[`GIT_CONFIG_VALUE_${i}`] = value;
  }
  return env;
}
export function applyManagedSshKey(env: NodeJS.ProcessEnv, key: SshKeySnapshot) {
  env.OPENCHAMBER_GIT_SSH_KEY = key.privateKeyPath;
  Object.assign(env, key.askpassEnv);
  env.GIT_SSH_COMMAND = helperShellCommand(wrapper);
  env.GIT_SSH_VARIANT = 'ssh';
  const paths: (string | undefined)[] = [key.sourcePath, key.privateKeyPath];
  if (key.askpassEnv) paths.push(key.askpassEnv.OPENCHAMBER_GIT_SSH_PASSPHRASE);
  return paths;
}
