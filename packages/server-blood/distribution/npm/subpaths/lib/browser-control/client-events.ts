import { acceptsToolViewEvent } from '../nodes/tool-view.js';
import { createPreferredBrowserClient } from './preferred-client.js';
import type * as API from '../../../contracts/lib/browser-control/client-events.js';
export type { BrowserClientEvent } from '../../../contracts/lib/browser-control/client-events.js';

export const createBrowserClientEvents: typeof API.createBrowserClientEvents = ({ clients, writeEvent }) => {
  function send(event: API.BrowserClientEvent, anyClient = false) {
    let delivered = 0;
    for (const client of clients) {
      if (!anyClient && client.openchamberBrowserCapable !== true) continue;
      if (!acceptsToolViewEvent(client, event)) continue;
      try {
        writeEvent(client, event);
        delivered++;
      } catch { clients.delete(client); }
    }
    return delivered;
  }
  const preferredClient = createPreferredBrowserClient({
    getClients: () => clients,
    broadcast: connectionId => { send({ type: 'openchamber:browser-control-preferred', properties: { connectionId } }); },
  });
  return {
    preferredClient, connectedClientCount: () => clients.size,
    emitRequest: ({ requestId, action, parameters, context, timeoutMs }) => send({
      type: 'openchamber:browser-control-request',
      properties: { requestId, action, parameters, context, timeoutMs, preferredConnectionId: preferredClient.current() },
    }, action === 'browser.open'),
  };
};
