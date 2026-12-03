import fs from 'node:fs';
import net from 'node:net';
import { z } from 'zod';
import {
  PROTOCOL_VERSION,
  attachLineReader,
  controlEndpoint,
  createRequester,
  newNonce,
  proofFor,
  proofMatches,
  sendMessage,
  serveRequest,
  serviceInfoSchema,
  serviceKeyPath,
} from './protocol.mjs';

const PROBE_TIMEOUT_MS = 5_000;
const workingSchema = z.object({ count: z.number().int().nonnegative().nullable() });

export const probeRunningService = ({ userDataDir, timeoutMs = PROBE_TIMEOUT_MS }) => new Promise((resolve) => {
  let socket = null;
  let settled = false;
  const finish = (value) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    socket?.destroy();
    resolve(value);
  };
  const timer = setTimeout(() => finish(null), timeoutMs);
  try {
    socket = net.connect(controlEndpoint(userDataDir));
  } catch {
    finish(null);
    return;
  }
  const requester = createRequester(socket);
  const clientNonce = newNonce();
  let key = null;
  let welcomed = false;
  socket.on('error', () => finish(null));
  socket.on('close', () => {
    requester.failAll(new Error('the server closed the control channel'));
    finish(null);
  });
  attachLineReader(socket, (message) => {
    if (welcomed) {
      if (message.t === 'res') requester.settle(message);
      else if (message.t === 'req') void serveRequest(socket, message, {});
      return;
    }
    if (message.t === 'challenge') {
      try {
        key = fs.readFileSync(serviceKeyPath(userDataDir), 'utf8').trim();
      } catch {
        finish(null);
        return;
      }
      sendMessage(socket, { t: 'hello', protocol: PROTOCOL_VERSION, nonce: clientNonce, proof: proofFor(key, 'client', message.nonce) });
      return;
    }
    if (message.t !== 'welcome' || !key || !proofMatches(key, 'server', clientNonce, message.proof)) {
      finish(null);
      return;
    }
    const info = serviceInfoSchema.safeParse(message.info);
    if (!info.success) {
      finish(null);
      return;
    }
    welcomed = true;
    void requester.request('getWorkingSessions', null, { timeoutMs })
      .then((value) => workingSchema.safeParse(value).data?.count ?? null, () => null)
      .then((workingSessions) => finish({ buildId: info.data.buildId, pid: info.data.pid, workingSessions }));
  }, () => finish(null));
});
