import http from 'node:http';
import net from 'node:net';

const SERVER_DOWN_LIMIT_MS = 30_000;
const HEALTH_TIMEOUT_MS = 5000;

const UPDATE_PROBE = "if ps -A -ww -o args= | grep -Eq '[u]pdate-install\\.failed|openchamber[^ ]* [u]pdate( |$)'; then echo updating; fi";

export const isLocalTunnelReachable = async (localPort) => {
  return await new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: localPort });
    const finish = (value) => {
      socket.destroy();
      resolve(value);
    };
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
    socket.setTimeout(500, () => finish(false));
  });
};

const closedUnanswered = (localPort) => new Promise((resolve) => {
  const request = http.get({ host: '127.0.0.1', port: localPort, path: '/health', agent: false }, (response) => {
    response.resume();
    resolve(false);
  });
  request.setTimeout(HEALTH_TIMEOUT_MS, () => {
    resolve(false);
    request.destroy();
  });
  request.on('error', (error) => resolve(error.code === 'ECONNRESET' || error.code === 'EPIPE'));
});

export const createServerWatch = (runRemoteCommand) => {
  let downSince = null;
  return async ({ instance, parsed, controlPath, localPort }) => {
    if (instance.remoteOpenchamber.mode !== 'managed') return false;
    if (!(await closedUnanswered(localPort))) {
      downSince = null;
      return false;
    }
    downSince ??= Date.now();
    if (Date.now() - downSince < SERVER_DOWN_LIMIT_MS) return false;
    const output = await runRemoteCommand(parsed, controlPath, UPDATE_PROBE).catch(() => '');
    return output.trim() !== 'updating';
  };
};
