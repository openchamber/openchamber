import type { Socket } from 'node:net';

import { z } from 'zod';

import { openRelaySocket } from './relay-socket.js';

import { createClientHandshake } from './client-handshake.js';
import type { ClientHandshake } from './client-handshake.js';
import { RELAY_PROTOCOL_VERSION } from './e2ee.js';
import type { RelayChannel } from './e2ee.js';
import {
  DEFAULT_BATCH_WINDOW_MS,
  TunnelFrameType,
  createFragmentAssembler,
  createOutboundFrameBatcher,
  createStreamIdAllocator,
  decodeFrameBatch,
  decodeTunnelFrame,
  encodeDeliveryAck,
  encodeFrameBatch,
  encodeTunnelFrame,
  frameStreamId,
} from './tunnel-codec.js';
import type { TunnelFrame } from './tunnel-codec.js';
import { abortError, createTunnelFetch, createTunnelSocketOpener, isText, toError } from './tunnel-streams.js';
import type { ActiveChannel } from './tunnel-streams.js';

export type { RelayTunnelSocket, TunnelBody, TunnelFetchInit } from './tunnel-streams.js';

const EMPTY_PAYLOAD = new Uint8Array(0);

export const RelayClientCloseCode = {
  DuplicateClient: 4002,
  AuthFailed: 4010,
  LimitExceeded: 4029,
} as const;

const TERMINAL_CLOSE_CODES = new Set<number>(Object.values(RelayClientCloseCode));

const CLOSE_MESSAGES = new Map<number, string>([
  [RelayClientCloseCode.AuthFailed, 'relay authentication failed'],
  [RelayClientCloseCode.DuplicateClient, 'relay connection replaced by another client'],
  [RelayClientCloseCode.LimitExceeded, 'relay connection limit reached'],
]);

const ACK_THRESHOLD_BYTES = 16 * 1024;
const ACK_DELAY_MS = 10;
const ABORT_DELIVERY_MS = 30_000;
const ABORT_POLL_MS = 20;
const RETIRE_CLOSE_CODE = 1000;
const WS_CONNECTING = 0;
const WS_OPEN = 1;

const retireSchema = z.object({ type: z.literal('relay-retire'), code: z.number().int(), reason: z.string().catch('') });
const parseRelayRetire = (raw: string) => {
  try {
    const parsed = retireSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export interface TunnelWireSocket {
  readonly readyState: number;
  readonly bufferedAmount?: number;
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(code?: number, reason?: string): void;
  terminate?(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string | Uint8Array<ArrayBuffer> }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: (() => void) | null;
}

export const openGlobalWebSocket = (url: string): TunnelWireSocket => {
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const wire: TunnelWireSocket = {
    get readyState() {
      return ws.readyState;
    },
    get bufferedAmount() {
      return ws.bufferedAmount;
    },
    send(data) {
      ws.send(data);
    },
    close(code, reason) {
      ws.close(code, reason);
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  ws.onopen = () => wire.onopen?.();
  ws.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
    const { data } = event;
    if (isText(data)) wire.onmessage?.({ data });
    else if (data instanceof ArrayBuffer) wire.onmessage?.({ data: new Uint8Array(data) });
  };
  ws.onclose = (event) => wire.onclose?.({ code: event.code, reason: event.reason });
  ws.onerror = () => wire.onerror?.();
  return wire;
};

export const openRelayWire = (url: string): TunnelWireSocket => {
  const ws = openRelaySocket(url);
  let transport: Socket | null = null;
  ws.once('upgrade', (response) => { transport = response.socket; });
  const wire: TunnelWireSocket = {
    get readyState() {
      return ws.readyState;
    },
    get bufferedAmount() {
      return ws.bufferedAmount;
    },
    send(data) {
      ws.send(data);
    },
    close(code, reason) {
      ws.close(code, reason);
    },
    terminate() {
      if (transport && !transport.destroyed) transport.resetAndDestroy();
      ws.terminate();
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };
  ws.on('open', () => wire.onopen?.());
  ws.on('message', (data, isBinary) => {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(Buffer.isBuffer(data) ? data : Buffer.concat(Array.isArray(data) ? data : []));
    if (isBinary) wire.onmessage?.({ data: bytes });
    else wire.onmessage?.({ data: Buffer.from(bytes).toString('utf8') });
  });
  ws.on('close', (code, reason) => wire.onclose?.({ code, reason: reason.toString('utf8') }));
  ws.on('error', () => wire.onerror?.());
  return wire;
};

export type RelayTunnelState = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'error';

export interface RelayTunnelStatus {
  state: RelayTunnelState;
  lastError?: string;
  terminal?: boolean;
  closeCode?: number;
}

export interface RelayTunnelClientOptions {
  relayUrl: string;
  serverId: string;
  hostEncPubJwk: JsonWebKey;
  appVersion: string;
  platform: string;
  createWireSocket?: (url: string) => TunnelWireSocket;
  helloRetryMs?: number;
  helloTimeoutMs?: number;
  pingIntervalMs?: number;
  pingTimeoutMs?: number;
  batchWindowMs?: number;
  abortDeliveryMs?: number;
  batch?: boolean;
  flowControl?: boolean;
  reconnectBaseDelayMs?: number;
  reconnectMaxDelayMs?: number;
}

type ChannelWaiter = {
  resolve(channel: ActiveChannel): void;
  reject(error: Error): void;
};

export const createRelayTunnelClient = (options: RelayTunnelClientOptions) => {
  const helloRetryMs = options.helloRetryMs ?? 1_000;
  const helloTimeoutMs = options.helloTimeoutMs ?? 30_000;
  const pingIntervalMs = options.pingIntervalMs ?? 30_000;
  const pingTimeoutMs = options.pingTimeoutMs ?? 15_000;
  const abortDeliveryMs = options.abortDeliveryMs ?? ABORT_DELIVERY_MS;
  const advertiseBatch = options.batch !== false;
  const reconnectBaseDelayMs = options.reconnectBaseDelayMs ?? 1_000;
  const reconnectMaxDelayMs = options.reconnectMaxDelayMs ?? 30_000;
  const createWire = options.createWireSocket ?? openRelayWire;

  let closed = false;
  let terminalError: Error | null = null;
  let status: RelayTunnelStatus = { state: 'idle' };
  const statusListeners = new Set<(next: RelayTunnelStatus) => void>();
  let activeChannel: ActiveChannel | null = null;
  let currentWire: TunnelWireSocket | null = null;
  let currentAttemptCleanup: (() => void) | null = null;
  let attemptGeneration = 0;
  let consecutiveFailures = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let channelWaiters: ChannelWaiter[] = [];

  const setStatus = (next: RelayTunnelStatus) => {
    if (
      status.state === next.state
      && status.lastError === next.lastError
      && status.terminal === next.terminal
      && status.closeCode === next.closeCode
    ) return;
    status = next;
    for (const listener of statusListeners) {
      try {
        listener(status);
      } catch {
        continue;
      }
    }
  };

  const rejectWaiters = (error: Error) => {
    const waiters = channelWaiters;
    channelWaiters = [];
    for (const waiter of waiters) waiter.reject(error);
  };

  const resolveWaiters = (channel: ActiveChannel) => {
    const waiters = channelWaiters;
    channelWaiters = [];
    for (const waiter of waiters) waiter.resolve(channel);
  };

  const failChannelStreams = (channel: ActiveChannel, error: Error) => {
    channel.dead = true;
    const handlers = Array.from(channel.streams.values());
    channel.streams.clear();
    for (const handler of handlers) {
      try {
        handler.fail(error);
      } catch {
        continue;
      }
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer === null) return;
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    const attemptIndex = Math.max(0, consecutiveFailures - 1);
    const delay = Math.min(reconnectMaxDelayMs, reconnectBaseDelayMs * 2 ** Math.min(attemptIndex, 10));
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      void connect();
    }, delay);
    reconnectTimer.unref?.();
  };

  const buildRelayWsUrl = () => {
    const url = new URL(options.relayUrl);
    url.searchParams.set('v', String(RELAY_PROTOCOL_VERSION));
    url.searchParams.set('role', 'client');
    url.searchParams.set('serverId', options.serverId);
    url.searchParams.set('appId', 'openchamber');
    url.searchParams.set('appVersion', options.appVersion);
    url.searchParams.set('platform', options.platform);
    return url.toString();
  };

  const retireWire = (wire: TunnelWireSocket) => {
    try {
      if (wire.readyState === WS_OPEN) wire.close(RETIRE_CLOSE_CODE, 'retired');
      else if (wire.readyState === WS_CONNECTING) wire.close();
    } catch {
      return;
    }
  };

  const connect = async () => {
    if (closed) return;
    clearReconnectTimer();
    attemptGeneration += 1;
    const generation = attemptGeneration;
    const starting: RelayTunnelStatus = { state: consecutiveFailures > 0 ? 'reconnecting' : 'connecting' };
    if (status.lastError !== undefined) starting.lastError = status.lastError;
    setStatus(starting);

    const failAttempt = (error: Error, asErrorState: boolean) => {
      if (generation !== attemptGeneration || closed) return;
      rejectWaiters(error);
      consecutiveFailures += 1;
      setStatus({ state: asErrorState ? 'error' : 'reconnecting', lastError: error.message });
      scheduleReconnect();
    };

    let handshake: ClientHandshake;
    try {
      handshake = await createClientHandshake(options.hostEncPubJwk, { batch: advertiseBatch, flowControl: options.flowControl });
    } catch (error) {
      failAttempt(toError(error), true);
      return;
    }
    if (generation !== attemptGeneration || closed) return;

    let wire: TunnelWireSocket;
    try {
      wire = createWire(buildRelayWsUrl());
    } catch (error) {
      failAttempt(toError(error), false);
      return;
    }
    currentWire = wire;

    let settled = false;
    let helloInterval: ReturnType<typeof setInterval> | null = null;
    let helloDeadline: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let pongDeadline: ReturnType<typeof setTimeout> | null = null;
    let recvChain: Promise<void> = Promise.resolve();
    let channel: ActiveChannel | null = null;
    let cryptoChannel: RelayChannel | null = null;
    let batchNegotiated = false;
    let flowControlNegotiated = false;
    let receivedBytes = 0;
    let acknowledgedBytes = 0;
    let ackTimer: ReturnType<typeof setTimeout> | null = null;
    let batcher: ReturnType<typeof createOutboundFrameBatcher> | null = null;
    let lastReceivedAt = Date.now();

    const cleanupTimers = () => {
      if (ackTimer !== null) clearTimeout(ackTimer);
      ackTimer = null;
      if (helloInterval !== null) clearInterval(helloInterval);
      helloInterval = null;
      if (helloDeadline !== null) clearTimeout(helloDeadline);
      helloDeadline = null;
      if (pingTimer !== null) clearInterval(pingTimer);
      pingTimer = null;
      if (pongDeadline !== null) clearTimeout(pongDeadline);
      pongDeadline = null;
      batcher?.dispose();
      batcher = null;
    };
    currentAttemptCleanup = cleanupTimers;

    const failAttemptLocal = (error: Error, asErrorState = false, terminalCloseCode: number | null = null) => {
      if (settled || generation !== attemptGeneration) return;
      settled = true;
      if (terminalCloseCode !== null) terminalError = error;
      cleanupTimers();
      if (channel) {
        activeChannel = null;
        failChannelStreams(channel, new Error(`relay tunnel reset: ${error.message}`));
      }
      rejectWaiters(error);
      retireWire(wire);
      if (currentWire === wire) currentWire = null;
      if (closed) return;
      consecutiveFailures += 1;
      if (terminalCloseCode !== null) {
        setStatus({ state: 'error', lastError: error.message, terminal: true, closeCode: terminalCloseCode });
        return;
      }
      setStatus({ state: asErrorState ? 'error' : 'reconnecting', lastError: error.message });
      scheduleReconnect();
    };

    const sendHello = () => {
      try {
        wire.send(handshake.helloText);
      } catch {
        return;
      }
    };

    const establish = (established: RelayChannel, batch: boolean, flowControl: boolean) => {
      cryptoChannel = established;
      batchNegotiated = batch;
      flowControlNegotiated = flowControl;
      if (helloInterval !== null) clearInterval(helloInterval);
      helloInterval = null;
      if (helloDeadline !== null) clearTimeout(helloDeadline);
      helloDeadline = null;
      const allocator = createStreamIdAllocator();
      const outbox: Array<{ frames: Uint8Array<ArrayBuffer>[]; batched: boolean }> = [];
      const delivered = new WeakMap<Uint8Array, () => void>();
      let outboxBytes = 0;
      let pumping = false;
      let wireWritten = 0;
      const sizeOfFrames = (frames: Uint8Array[]) => frames.reduce((total, frame) => total + frame.length, 0);
      const pumpOutbox = async () => {
        if (pumping) return;
        pumping = true;
        try {
          for (let entry = outbox.shift(); entry && !channelObj.dead; entry = outbox.shift()) {
            const [first] = entry.frames;
            if (first === undefined) continue;
            const plaintext = entry.batched ? encodeFrameBatch(entry.frames) : first;
            try {
              const encrypted = await established.encryptor.encrypt(plaintext);
              if (channelObj.dead) return;
              wire.send(encrypted);
              wireWritten += encrypted.length;
            } finally {
              outboxBytes -= sizeOfFrames(entry.frames);
            }
            for (const frame of entry.frames) delivered.get(frame)?.();
          }
        } catch {
          failAttemptLocal(new Error('relay encrypt/send failed'));
        } finally {
          pumping = false;
        }
      };
      const sendFrames = (frames: Uint8Array<ArrayBuffer>[], batched: boolean) => {
        outbox.push({ frames, batched });
        outboxBytes += sizeOfFrames(frames);
        void pumpOutbox();
      };
      const localBatcher = batch
        ? createOutboundFrameBatcher({ windowMs: options.batchWindowMs ?? DEFAULT_BATCH_WINDOW_MS, sendBatch: (frames) => sendFrames(frames, true) })
        : null;
      batcher = localBatcher;
      const wireFlushed = () => wireWritten - (wire.bufferedAmount ?? 0);
      const watchAbort = (frame: Uint8Array) => {
        const deadline = Date.now() + abortDeliveryMs;
        let leftAt: number | null = null;
        delivered.set(frame, () => { leftAt = wireWritten; });
        const check = () => {
          if (channelObj.dead) return;
          if (leftAt !== null && wireFlushed() >= leftAt) return;
          if (Date.now() >= deadline) {
            wire.terminate?.();
            failAttemptLocal(new Error('relay could not deliver a stream abort'));
            return;
          }
          setTimeout(check, ABORT_POLL_MS).unref?.();
        };
        check();
      };
      const channelObj: ActiveChannel = {
        streams: new Map(),
        assembler: createFragmentAssembler(),
        nextStreamId: () => allocator.next(),
        dead: false,
        pendingBytes: () => outboxBytes + (wire.bufferedAmount ?? 0),
        send(frame) {
          if (channelObj.dead) return;
          if (localBatcher) localBatcher.enqueue(frame);
          else sendFrames([frame], false);
        },
        abortStream(streamId, frame) {
          if (channelObj.dead) return;
          localBatcher?.dropStream(streamId);
          for (const entry of outbox) {
            const kept = entry.frames.filter((queued) => frameStreamId(queued) !== streamId);
            outboxBytes -= sizeOfFrames(entry.frames) - sizeOfFrames(kept);
            entry.frames = kept;
          }
          watchAbort(frame);
          channelObj.send(frame);
        },
      };
      channel = channelObj;
      activeChannel = channelObj;
      consecutiveFailures = 0;
      lastReceivedAt = Date.now();
      setStatus({ state: 'connected' });
      resolveWaiters(channelObj);
      pingTimer = setInterval(() => {
        if (Date.now() - lastReceivedAt < pingIntervalMs) return;
        channelObj.send(encodeTunnelFrame(TunnelFrameType.Ping, 0, EMPTY_PAYLOAD));
        if (pongDeadline === null) {
          pongDeadline = setTimeout(() => {
            pongDeadline = null;
            failAttemptLocal(new Error('relay keepalive timeout'));
          }, pingTimeoutMs);
          pongDeadline.unref?.();
        }
      }, pingIntervalMs);
      pingTimer.unref?.();
    };

    const acknowledgeDelivery = () => {
      if (ackTimer !== null) clearTimeout(ackTimer);
      ackTimer = null;
      if (!channel || channel.dead || receivedBytes === acknowledgedBytes) return;
      acknowledgedBytes = receivedBytes;
      channel.send(encodeTunnelFrame(TunnelFrameType.DeliveryAck, 0, encodeDeliveryAck(receivedBytes)));
    };

    const handleTunnelFrame = (channelObj: ActiveChannel, plaintext: Uint8Array) => {
      let frame: TunnelFrame;
      try {
        frame = decodeTunnelFrame(plaintext);
      } catch (error) {
        failAttemptLocal(toError(error));
        return;
      }
      if (frame.frameType === TunnelFrameType.DeliveryAck) {
        failAttemptLocal(new Error('unexpected downstream delivery acknowledgement'));
        return;
      }
      if (flowControlNegotiated && frame.streamId !== 0) {
        receivedBytes += plaintext.length;
        if (ackTimer === null) ackTimer = setTimeout(acknowledgeDelivery, ACK_DELAY_MS);
      }
      lastReceivedAt = Date.now();
      if (pongDeadline !== null) clearTimeout(pongDeadline);
      pongDeadline = null;
      if (frame.frameType === TunnelFrameType.Ping) {
        channelObj.send(encodeTunnelFrame(TunnelFrameType.Pong, frame.streamId, EMPTY_PAYLOAD));
        return;
      }
      if (frame.frameType === TunnelFrameType.Pong) return;

      let payload = frame.payload;
      if (frame.frameType === TunnelFrameType.WsText || frame.frameType === TunnelFrameType.WsBinary) {
        let complete: Uint8Array<ArrayBuffer> | null;
        try {
          complete = channelObj.assembler.push(frame);
        } catch (error) {
          failAttemptLocal(toError(error));
          return;
        }
        if (complete === null) return;
        payload = complete;
      } else if (frame.hasMoreFragments) {
        failAttemptLocal(new Error('unexpected fragmented tunnel frame'));
        return;
      }
      channelObj.streams.get(frame.streamId)?.handleFrame(frame.frameType, payload);
    };

    const handleRelayClose = (code: number) => {
      const terminal = TERMINAL_CLOSE_CODES.has(code);
      failAttemptLocal(new Error(CLOSE_MESSAGES.get(code) ?? `relay socket closed (code ${code})`), terminal, terminal ? code : null);
    };

    wire.onopen = () => {
      if (settled || generation !== attemptGeneration) return;
      sendHello();
      helloInterval = setInterval(sendHello, helloRetryMs);
      helloInterval.unref?.();
    };

    wire.onmessage = (event) => {
      if (settled || generation !== attemptGeneration) return;
      const { data } = event;
      if (isText(data)) {
        const retire = parseRelayRetire(data);
        if (retire) {
          handleRelayClose(retire.code);
          return;
        }
        recvChain = recvChain
          .then(async () => {
            if (settled || generation !== attemptGeneration) return;
            const action = await handshake.handleText(data);
            if (action.type === 'established') {
              if (!cryptoChannel) establish(action.channel, action.batch, action.flowControl);
            } else if (action.type === 'fail') {
              failAttemptLocal(new Error(`relay handshake failed: ${action.reason}`));
            }
          })
          .catch((error) => failAttemptLocal(toError(error)));
        return;
      }
      recvChain = recvChain
        .then(async () => {
          if (settled || generation !== attemptGeneration) return;
          const currentChannel = channel;
          const currentCrypto = cryptoChannel;
          if (!currentChannel || !currentCrypto) {
            failAttemptLocal(new Error('encrypted frame before handshake completed'));
            return;
          }
          let frames: Uint8Array[];
          try {
            const plaintext = await currentCrypto.decryptor.decrypt(data);
            frames = batchNegotiated ? decodeFrameBatch(plaintext) : [plaintext];
          } catch (error) {
            failAttemptLocal(toError(error));
            return;
          }
          for (const frame of frames) {
            if (settled || generation !== attemptGeneration || currentChannel.dead) return;
            handleTunnelFrame(currentChannel, frame);
          }
          if (flowControlNegotiated && receivedBytes - acknowledgedBytes >= ACK_THRESHOLD_BYTES) acknowledgeDelivery();
        })
        .catch((error) => failAttemptLocal(toError(error)));
    };

    wire.onclose = (event) => handleRelayClose(event.code);
    wire.onerror = () => undefined;

    helloDeadline = setTimeout(() => {
      helloDeadline = null;
      failAttemptLocal(new Error('relay handshake timeout'), true);
    }, helloTimeoutMs);
    helloDeadline.unref?.();
  };

  const waitForChannel = (signal?: AbortSignal | null) => {
    if (closed) return Promise.reject(new Error('relay tunnel closed'));
    if (signal?.aborted) return Promise.reject(abortError());
    if (terminalError) return Promise.reject(terminalError);
    if (activeChannel && !activeChannel.dead) return Promise.resolve(activeChannel);
    return new Promise<ActiveChannel>((resolve, reject) => {
      let onAbort: (() => void) | null = null;
      const waiter: ChannelWaiter = {
        resolve(channel) {
          if (onAbort) signal?.removeEventListener('abort', onAbort);
          resolve(channel);
        },
        reject(error) {
          if (onAbort) signal?.removeEventListener('abort', onAbort);
          reject(error);
        },
      };
      if (signal) {
        onAbort = () => {
          channelWaiters = channelWaiters.filter((entry) => entry !== waiter);
          reject(abortError());
        };
        signal.addEventListener('abort', onAbort, { once: true });
      }
      channelWaiters.push(waiter);
    });
  };

  const tunnelFetch = createTunnelFetch(waitForChannel);
  const openTunnelWebSocket = createTunnelSocketOpener(waitForChannel);

  const retry = () => {
    if (closed || terminalError === null) return;
    terminalError = null;
    void connect();
  };

  const close = () => {
    if (closed) return;
    closed = true;
    attemptGeneration += 1;
    clearReconnectTimer();
    currentAttemptCleanup?.();
    currentAttemptCleanup = null;
    const channel = activeChannel;
    activeChannel = null;
    const error = new Error('relay tunnel closed');
    if (channel) failChannelStreams(channel, error);
    rejectWaiters(error);
    if (currentWire) retireWire(currentWire);
    currentWire = null;
    setStatus({ state: 'idle' });
  };

  void connect();

  return {
    fetch: tunnelFetch,
    openWebSocket: openTunnelWebSocket,
    getStatus: () => status,
    subscribeStatus(listener: (next: RelayTunnelStatus) => void) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
    retry,
    close,
  };
};

export type RelayTunnelClient = ReturnType<typeof createRelayTunnelClient>;
