const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

const NODE_DISPATCHER_SYMBOLS = ['undici.globalDispatcher.2', 'undici.globalDispatcher.1'];

export const nodeUsesEnvProxy = (scope = globalThis) => NODE_DISPATCHER_SYMBOLS.some(
  (name) => scope[Symbol.for(name)]?.constructor?.name === 'EnvHttpProxyAgent',
);

const bundledUndiciMajor = () => Number(String(process.versions.undici ?? '0').split('.')[0]);

export const noProxyWithLoopback = (value, { wildcardEntries = bundledUndiciMajor() >= 8 } = {}) => {
  const listed = (value ?? '').trim();
  if (listed === '*') return listed;
  const entries = listed.split(/[\s,]+/).filter((entry) => entry && (wildcardEntries || entry !== '*'));
  return [...entries, ...LOOPBACK_HOSTS].join(',');
};

export const createHttp1Dispatcher = (undici, { env = process.env, envProxy = nodeUsesEnvProxy() } = {}) => (
  envProxy
    ? new undici.EnvHttpProxyAgent({
      allowH2: false,
      proxyTls: { allowH2: false },
      proxyTunnel: bundledUndiciMajor() < 8,
      noProxy: noProxyWithLoopback(env.no_proxy ?? env.NO_PROXY),
    })
    : new undici.Agent({ allowH2: false })
);

export const useHttp1ForFetch = async ({ env = process.env, warn = (message) => process.stderr.write(`${message}\n`) } = {}) => {
  const envProxy = nodeUsesEnvProxy();
  let undici;
  try {
    undici = await import('undici');
  } catch (error) {
    warn(`[opencode-server] outbound requests keep the runtime's default protocol: undici did not load (${error instanceof Error ? error.message : String(error)})`);
    return false;
  }
  undici.setGlobalDispatcher(createHttp1Dispatcher(undici, { env, envProxy }));
  return true;
};
