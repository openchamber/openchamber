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

const HANDSHAKE_TIMEOUT_MS = 5_000;
const WORK_READ_TIMEOUT_MS = 20_000;
const NOT_LISTENING = new Set(['ENOENT', 'ECONNREFUSED']);
const workSchema = z.object({ count: z.number().int().nonnegative().nullable(), survivesRelaunch: z.boolean() });

const unknownService = (buildId) => ({ buildId, workingSessions: null, survivesRelaunch: null });

export const probeRunningService = ({ userDataDir, handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS, workTimeoutMs = WORK_READ_TIMEOUT_MS }) => new Promise((resolve) => {
  let socket = null;
  let settled = false;
  const finish = (value) => {
    if (settled) return;
    settled = true;
    clearTimeout(handshakeTimer);
    socket?.destroy();
    resolve(value);
  };
  const handshakeTimer = setTimeout(() => finish(unknownService(null)), handshakeTimeoutMs);
  try {
    socket = net.connect(controlEndpoint(userDataDir));
  } catch {
    finish(unknownService(null));
    return;
  }
  const requester = createRequester(socket);
  const clientNonce = newNonce();
  let key = null;
  let buildId = null;
  socket.on('error', (error) => finish(buildId === null && NOT_LISTENING.has(error?.code) ? null : unknownService(buildId)));
  socket.on('close', () => {
    requester.failAll(new Error('the server closed the control channel'));
    finish(unknownService(buildId));
  });
  attachLineReader(socket, (message) => {
    if (buildId !== null) {
      if (message.t === 'res') requester.settle(message);
      else if (message.t === 'req') void serveRequest(socket, message, {});
      return;
    }
    if (message.t === 'challenge') {
      if (message.observers !== true) {
        finish(unknownService(null));
        return;
      }
      try {
        key = fs.readFileSync(serviceKeyPath(userDataDir), 'utf8').trim();
      } catch {
        finish(unknownService(null));
        return;
      }
      sendMessage(socket, { t: 'hello', protocol: PROTOCOL_VERSION, nonce: clientNonce, proof: proofFor(key, 'client', message.nonce), role: 'observer' });
      return;
    }
    const info = message.t === 'welcome' && key && proofMatches(key, 'server', clientNonce, message.proof) ? serviceInfoSchema.safeParse(message.info) : null;
    if (!info?.success) {
      finish(unknownService(null));
      return;
    }
    buildId = info.data.buildId;
    clearTimeout(handshakeTimer);
    void requester.request('getWorkingSessions', null, { timeoutMs: workTimeoutMs }).then(
      (value) => {
        const work = workSchema.safeParse(value);
        finish(work.success ? { buildId, workingSessions: work.data.count, survivesRelaunch: work.data.survivesRelaunch } : unknownService(buildId));
      },
      () => finish(unknownService(buildId)),
    );
  }, () => finish(unknownService(buildId)));
});
