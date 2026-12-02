const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

const ENV_PROXY_FLAG = /^--(no-)?use[-_]env[-_]proxy$/;

const optionTokens = (value) => (value.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((token) => token.replace(/^(["'])(.*)\1$/, '$2'));

export const usesEnvProxy = ({ env = process.env, execArgv = process.execArgv } = {}) => {
  let flagged = null;
  for (const token of [...optionTokens(env.NODE_OPTIONS ?? ''), ...execArgv]) {
    const match = ENV_PROXY_FLAG.exec(token);
    if (match) flagged = !match[1];
  }
  return flagged ?? env.NODE_USE_ENV_PROXY === '1';
};

export const noProxyWithLoopback = (value) => {
  const listed = (value ?? '').trim();
  if (listed === '*') return listed;
  return [listed, ...LOOPBACK_HOSTS].filter(Boolean).join(',');
};

export const createHttp1Dispatcher = (undici, { env = process.env, execArgv = process.execArgv } = {}) => (
  usesEnvProxy({ env, execArgv })
    ? new undici.EnvHttpProxyAgent({
      allowH2: false,
      proxyTls: { allowH2: false },
      proxyTunnel: true,
      noProxy: noProxyWithLoopback(env.no_proxy ?? env.NO_PROXY),
    })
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
