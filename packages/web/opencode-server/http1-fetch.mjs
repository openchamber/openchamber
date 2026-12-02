const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

const ENV_PROXY_FLAG = /(?:^|\s)--use-env-proxy(?:[=\s]|$)/;

export const usesEnvProxy = ({ env = process.env, execArgv = process.execArgv } = {}) => (
  env.NODE_USE_ENV_PROXY === '1' || ENV_PROXY_FLAG.test([...execArgv, env.NODE_OPTIONS ?? ''].join(' '))
);

export const noProxyWithLoopback = (value) => {
  const listed = (value ?? '').trim();
  if (listed === '*') return listed;
  return [listed, ...LOOPBACK_HOSTS].filter(Boolean).join(',');
};

export const createHttp1Dispatcher = (undici, { env = process.env, execArgv = process.execArgv } = {}) => (
  usesEnvProxy({ env, execArgv })
    ? new undici.EnvHttpProxyAgent({ allowH2: false, noProxy: noProxyWithLoopback(env.NO_PROXY ?? env.no_proxy) })
    : new undici.Agent({ allowH2: false })
);

export const useHttp1ForFetch = async ({ env = process.env, execArgv = process.execArgv, warn = (message) => process.stderr.write(`${message}\n`) } = {}) => {
  let undici;
  try {
    undici = await import('undici');
  } catch (error) {
    warn(`[opencode-server] outbound requests keep the runtime's default protocol: undici did not load (${error instanceof Error ? error.message : String(error)})`);
    return false;
  }
  undici.setGlobalDispatcher(createHttp1Dispatcher(undici, { env, execArgv }));
  return true;
};
