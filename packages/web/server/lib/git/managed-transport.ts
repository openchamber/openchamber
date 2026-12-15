import { fileURLToPath } from 'node:url';
import type { SshKeySnapshot } from './credential-resolver.js';
import { helperShellCommand } from './helper-launch.js';

const shellQuote = (value: string) => `'${String(value).replace(/'/g, `'\\''`)}'`;

const SSH_WRAPPER_PATH = fileURLToPath(new URL('./ssh-wrapper.js', import.meta.url));

export const managedSshCommand = (privateKeyPath: string) =>
  `OPENCHAMBER_GIT_SSH_KEY=${shellQuote(privateKeyPath)} ${helperShellCommand(SSH_WRAPPER_PATH)}`;
const MANAGED_ENV_NAMES = new Set([
  'GIT_ASKPASS', 'SSH_ASKPASS', 'SSH_ASKPASS_REQUIRE', 'GIT_CONFIG_COUNT', 'GIT_ALLOW_PROTOCOL',
  'GIT_CONFIG', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM',
  'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_SSH_VARIANT',
  'GIT_PROXY_COMMAND', 'SSH_AUTH_SOCK', 'OPENCHAMBER_GIT_SSH_KEY', 'OPENCHAMBER_GIT_SSH_PASSPHRASE',
  'OPENCHAMBER_GIT_SSH_EXECUTABLE',
  'GIT_SSL_CERT', 'GIT_SSL_KEY', 'GIT_SSL_CAINFO', 'GIT_SSL_CAPATH',
  'GIT_SSL_CIPHER_LIST', 'GIT_SSL_VERSION', 'GIT_SSL_NO_VERIFY',
  'GIT_SSL_CERT_PASSWORD_PROTECTED', 'CURL_CA_BUNDLE', 'SSL_CERT_FILE',
  'SSL_CERT_DIR', 'SSLKEYLOGFILE', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY',
  'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy', 'NETRC',
]);

export const managedEnvironment = (source: NodeJS.ProcessEnv, platform: NodeJS.Platform) => {
  const result = { ...source };
  for (const name of Object.keys(result)) {
    const normalized = platform === 'win32' ? name.toUpperCase() : name;
    if (MANAGED_ENV_NAMES.has(normalized)
      || /^GIT_CONFIG_(?:KEY|VALUE)_/.test(normalized)
      || /^GIT_TRACE(?:2)?(?:_|$)/.test(normalized)
      || normalized === 'GIT_CURL_VERBOSE'
      || normalized === 'GIT_REDIRECT_STDERR'
      || /^CURL_/.test(normalized)) delete result[name];
  }
  result.GIT_TERMINAL_PROMPT = '0';
  result.GIT_CONFIG_NOSYSTEM = '1';
  result.GIT_CONFIG_GLOBAL = platform === 'win32' ? 'NUL' : '/dev/null';
  return result;
};

const HTTP_CONFIG_RESETS = new Map([
  ['proxy', ''],
  ['sslverify', 'true'],
  ['sslcainfo', ''],
  ['sslcapath', ''],
  ['sslcert', ''],
  ['sslcerttype', ''],
  ['sslcertpasswordprotected', 'false'],
  ['sslkey', ''],
  ['sslkeytype', ''],
  ['extraheader', ''],
  ['cookiefile', ''],
  ['savecookies', 'false'],
  ['followredirects', 'false'],
  ['emptyauth', 'false'],
  ['delegation', 'none'],
  ['sslautoclientcert', 'false'],
]);
const CREDENTIAL_CONFIG_RESETS = new Map([
  ['helper', ''],
  ['askpass', ''],
  ['username', ''],
  ['interactive', 'false'],
  ['usehttppath', 'false'],
]);
const configResetValue = (key: string) => {
  const normalized = key.toLowerCase();
  const suffix = normalized.slice(normalized.lastIndexOf('.') + 1);
  if (normalized.startsWith('http.')) return HTTP_CONFIG_RESETS.get(suffix);
  if (normalized.startsWith('credential.')) return CREDENTIAL_CONFIG_RESETS.get(suffix);
  return undefined;
};

const nullDevice = (platform: NodeJS.Platform) => (platform === 'win32' ? 'NUL' : '/dev/null');

export const managedConfigKeysArgs = () => ['config', '--includes', '--name-only', '--get-regexp', '^(http|credential|url)\\.'];

export const isUrlRewriteKey = (key: string) => /^url\./i.test(key);

export const isolateManagedHome = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) => {
  for (const name of Object.keys(env)) {
    if (['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'HOMEDRIVE', 'HOMEPATH'].includes(name.toUpperCase())) delete env[name];
  }
  env.HOME = env.USERPROFILE = env.XDG_CONFIG_HOME = nullDevice(platform);
};

export const managedTransferConfig = async (env: NodeJS.ProcessEnv, protocol: string, platform: NodeJS.Platform,
  readConfigKeys: (env: NodeJS.ProcessEnv) => Promise<string[]>) => {
  env.GIT_ALLOW_PROTOCOL = protocol === 'http' ? 'https:http' : protocol === 'ssh' ? 'ssh' : 'https';
  if (protocol !== 'ssh') isolateManagedHome(env, platform);
  const configuredKeys = await readConfigKeys(env);
  if (configuredKeys.some(isUrlRewriteKey)) {
    throw Object.assign(new Error('This transport does not support repository URL rewrites'), { code: 'RUNTIME_UNSUPPORTED', status: 501 });
  }
  return { env, configuredKeys };
};

export const managedBaseConfigArgs = (platform: NodeJS.Platform) => [
  '-c', 'protocol.ext.allow=never',
  '-c', 'core.askPass=',
  '-c', 'credential.helper=',
  '-c', 'http.followRedirects=false',
  '-c', `core.hooksPath=${nullDevice(platform)}`,
];

const managedHttpsConfig = (rawEndpoint: string, configuredKeys: readonly string[]) => {
  const endpointHttpConfig = `http.${rawEndpoint}`;
  const entries: [string, string][] = [
    ['http.proxy', ''],
    ['http.sslVerify', 'true'],
    ['http.extraHeader', ''],
    ['http.cookieFile', ''],
    ['http.saveCookies', 'false'],
    ['http.emptyAuth', 'false'],
    ['http.delegation', 'none'],
    ['http.sslAutoClientCert', 'false'],
    ['credential.username', ''],
    ['credential.interactive', 'false'],
    ['submodule.recurse', 'false'],
    ['fetch.recurseSubmodules', 'false'],
    [`${endpointHttpConfig}.proxy`, ''],
    [`${endpointHttpConfig}.sslVerify`, 'true'],
    [`${endpointHttpConfig}.followRedirects`, 'false'],
    [`${endpointHttpConfig}.extraHeader`, ''],
    [`${endpointHttpConfig}.cookieFile`, ''],
    [`${endpointHttpConfig}.saveCookies`, 'false'],
    [`${endpointHttpConfig}.emptyAuth`, 'false'],
    [`${endpointHttpConfig}.delegation`, 'none'],
    [`${endpointHttpConfig}.sslAutoClientCert`, 'false'],
  ];
  for (const key of configuredKeys) {
    const reset = configResetValue(key);
    if (reset !== undefined) entries.push([key, reset]);
  }
  return entries;
};

export const managedHttpsConfigArgs = (rawEndpoint: string, configuredKeys: readonly string[]) => managedHttpsConfig(rawEndpoint, configuredKeys)
  .flatMap(([key, value]) => ['-c', `${key}=${value}`]);

export const managedHttpsConfigEnv = (rawEndpoint: string, configuredKeys: readonly string[]) => {
  const entries = managedHttpsConfig(rawEndpoint, configuredKeys);
  const env: NodeJS.ProcessEnv = { GIT_CONFIG_COUNT: String(entries.length) };
  entries.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = value;
  });
  return env;
};

export const applyManagedSshKey = (env: NodeJS.ProcessEnv, key: SshKeySnapshot) => {
  env.OPENCHAMBER_GIT_SSH_KEY = key.privateKeyPath;
  Object.assign(env, key.askpassEnv);
  env.GIT_SSH_COMMAND = helperShellCommand(SSH_WRAPPER_PATH);
  env.GIT_SSH_VARIANT = 'ssh';
  return [key.sourcePath, key.privateKeyPath, ...(key.askpassEnv ? [key.askpassEnv.OPENCHAMBER_GIT_SSH_PASSPHRASE] : [])];
};
