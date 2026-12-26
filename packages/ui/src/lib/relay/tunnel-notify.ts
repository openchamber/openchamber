import { TUNNEL_NO_ANSWER_HEADER, TunnelFrameType, type TunnelHttpRequestPayload } from './protocol';
import { encodeJsonPayload, encodeTunnelFrame } from './tunnel-codec';
import { normalizeTunnelRequest, sendTunnelRequestBody, type TunnelRequestInit } from './tunnel-payloads';

interface NotifyChannel {
  readonly dead: boolean;
  nextStreamId(): number;
  send(frame: Uint8Array): void;
  waitForUploadCapacity(stopped: () => boolean): Promise<void>;
}

export type TunnelNotify = (path: string, init: TunnelRequestInit) => Promise<void>;

export const createTunnelNotify = (waitForChannel: (signal?: AbortSignal) => Promise<NotifyChannel>): TunnelNotify =>
  async (path, init) => {
    const request = await normalizeTunnelRequest(path, init);
    const channel = await waitForChannel(request.signal);
    const streamId = channel.nextStreamId();
    const head: TunnelHttpRequestPayload = {
      method: request.method,
      path: request.path,
      query: request.query,
      headers: { ...request.headers, [TUNNEL_NO_ANSWER_HEADER]: '1' },
      hasBody: request.body !== null,
    };
    channel.send(encodeTunnelFrame(TunnelFrameType.HttpRequest, streamId, encodeJsonPayload(head)));
    await sendTunnelRequestBody(request, streamId, channel, () => channel.dead);
  };
