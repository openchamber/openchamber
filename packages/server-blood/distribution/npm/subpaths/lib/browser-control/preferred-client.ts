import type * as API from '../../../contracts/lib/browser-control/preferred-client.js';
export type { BrowserEventClient, PreferredBrowserClient } from '../../../contracts/lib/browser-control/preferred-client.js';

export const createPreferredBrowserClient: typeof API.createPreferredBrowserClient = ({ getClients, broadcast }) => {
  let preferred: string | null = null;
  function capable(id: string) {
    for (const client of getClients()) if (client.openchamberConnectionId === id) return client.openchamberBrowserCapable === true;
    return false;
  }
  const current = () => preferred && capable(preferred) ? preferred : null;
  return {
    current,
    markActive(id, previous = null) {
      if (!capable(id)) return null;
      const takesOver = previous === null || preferred === null || preferred === previous;
      if (takesOver && preferred !== id) {
        preferred = id;
        broadcast(id);
      }
      return current();
    },
  };
};
