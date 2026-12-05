import { describe, expect, it } from 'bun:test';

import { TunnelFrameType, createFragmentAssembler, decodeJsonPayload, decodeTunnelFrame, encodeJsonPayload } from './tunnel-codec.js';
import { createTunnelFetch } from './tunnel-streams.js';

const fakeChannel = () => {
  const sent = [];
  let handlerReady;
  const handler = new Promise((resolve) => { handlerReady = resolve; });
  const streams = new Map();
  const channel = {
    streams: {
      set: (id, value) => { streams.set(id, value); handlerReady(value); },
      get: (id) => streams.get(id),
      delete: (id) => streams.delete(id),
    },
    assembler: createFragmentAssembler(),
    nextStreamId: () => 1,
    send: (frame) => sent.push(decodeTunnelFrame(frame)),
    dead: false,
  };
  return { channel, sent, handler };
};

describe('tunnel response bodies', () => {
  it('fails only the stream whose unread body passes the limit, and tells the host to stop it', async () => {
    const { channel, sent, handler } = fakeChannel();
    const tunnelFetch = createTunnelFetch(async () => channel, 1024);
    const responding = tunnelFetch('/api/download');
    const stream = await handler;
    stream.handleFrame(TunnelFrameType.HttpResponse, encodeJsonPayload({ status: 200, headers: {} }));
    const response = await responding;
    stream.handleFrame(TunnelFrameType.HttpBody, new Uint8Array(800));
    expect(sent.some((frame) => frame.frameType === TunnelFrameType.StreamAbort)).toBe(false);
    stream.handleFrame(TunnelFrameType.HttpBody, new Uint8Array(800));
    const abort = sent.find((frame) => frame.frameType === TunnelFrameType.StreamAbort);
    expect(decodeJsonPayload(abort.payload, () => true)).toEqual({ reason: 'response body overflow' });
    await expect(response.arrayBuffer()).rejects.toThrow('unread');
  });

  it('keeps a body that is read as it arrives, however long it is', async () => {
    const { channel, handler } = fakeChannel();
    const tunnelFetch = createTunnelFetch(async () => channel, 1024);
    const responding = tunnelFetch('/api/download');
    const stream = await handler;
    stream.handleFrame(TunnelFrameType.HttpResponse, encodeJsonPayload({ status: 200, headers: {} }));
    const reader = (await responding).body.getReader();
    let received = 0;
    for (let index = 0; index < 8; index += 1) {
      stream.handleFrame(TunnelFrameType.HttpBody, new Uint8Array(800));
      received += (await reader.read()).value.length;
    }
    stream.handleFrame(TunnelFrameType.StreamEnd, new Uint8Array(0));
    expect((await reader.read()).done).toBe(true);
    expect(received).toBe(6400);
  });
});
