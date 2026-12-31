declare module '*/relay-fixture.test-support' {
  import type { IncomingMessage, ServerResponse } from 'node:http';

  export const startRelayFixture: (
    handler: (request: IncomingMessage, response: ServerResponse) => void,
    options?: { onClient?: (socket: { close: (code?: number) => void }) => void },
  ) => Promise<{
    route: { kind: 'relay'; relayUrl: string; serverId: string; hostEncPubJwk: { kty: string; crv: string; x: string; y: string } };
    clientUrls: URL[];
    close: () => void;
  }>;
}
