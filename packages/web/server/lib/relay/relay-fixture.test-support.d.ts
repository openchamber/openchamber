import type { IncomingMessage, RequestListener } from 'node:http';
import type { Duplex } from 'node:stream';
import type { WebSocket } from 'ws';

export interface RelayFixture {
  route: { kind: 'relay'; relayUrl: string; serverId: string; hostEncPubJwk: JsonWebKey };
  clientUrls: URL[];
  close: () => void;
}

export const startRelayBroker: (options?: { onClient?: (socket: WebSocket) => void }) => Promise<{ relayUrl: string; clientUrls: URL[]; close: () => void }>;

export const startRelayFixture: (handler: RequestListener, options?: {
  onUpgrade?: (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
  onClient?: (socket: WebSocket) => void;
}) => Promise<RelayFixture>;
