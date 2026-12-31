import * as sdk from '@openchamber/sdk';
import { browserProviderResultSchema } from '@openchamber/sdk/schemas';
import { binding } from '../../native.js';
import { GuestServiceError, proxyGuestServiceRequest } from '../guests/service.js';
import { BrowserControlError } from './broker.js';
import type * as API from '../../../contracts/lib/browser-control/provider.js';
import type { BrowserControlOptions, BrowserControlParameters } from '../../../contracts/lib/browser-control/broker.js';
export type { BrowserControlRouterOptions, BrowserProviderGuest, BrowserProviderReset } from '../../../contracts/lib/browser-control/provider.js';

type Provider = API.BrowserProviderGuest & { service: sdk.ServiceContribution };
const failure = binding<(name: string, code: string, message: string) => { message: string; status: number }>('browserControl.failure');
export const isBrowserProviderGuest: typeof API.isBrowserProviderGuest = (guest): guest is Provider => !!guest && guest.enabled !== false
  && sdk.serviceProvides(guest.service, 'browser') && sdk.isGuestApproved({
    requested: sdk.requestedGuestCapabilities(guest), granted: Array.isArray(guest.capabilityGrants) ? guest.capabilityGrants : [],
  });
function readResult(body: string) {
  try { return browserProviderResultSchema.safeParse(JSON.parse(body)).data; } catch { return undefined; }
}
export const createBrowserControlRouter: typeof API.createBrowserControlRouter = ({
  broker, readSettings, persistSettings, findGuest, persistPath, emitProviderReset, createId,
  proxyServiceRequest = proxyGuestServiceRequest, surfaceControl = { userControls: () => false, noteAgentActivity() {} },
}) => {
  async function selected() {
    const settings = await Promise.resolve().then(readSettings).catch(() => {
      throw new BrowserControlError('OpenChamber could not read which browser answers agent actions, so the action was not run. Try again.', 503);
    });
    const id = settings?.browserProvider ?? 'builtin';
    return id === 'builtin' ? null : String(id);
  }
  async function reset(guestId: string, guestName: string) {
    await persistSettings({ browserProvider: 'builtin' });
    emitProviderReset({ guestId, guestName });
  }
  async function ask(guest: Provider, action: string, parameters: BrowserControlParameters, { signal, timeoutMs, context }: BrowserControlOptions) {
    const { id, name, packageRoot, service, capabilityGrants } = guest;
    if (surfaceControl.userControls(id)) {
      throw new BrowserControlError('The user is interacting with this page in the panel right now, so the action was not run. '
        + 'Wait for them to hand control back, or ask them to. Nothing was changed.', 409);
    }
    surfaceControl.noteAgentActivity(id);
    const limit = action === 'browser.open' ? sdk.BROWSER_PROVIDER_OPEN_TIMEOUT_MS : sdk.BROWSER_PROVIDER_ACTION_TIMEOUT_MS;
    const body = JSON.stringify({ requestId: createId(), action, parameters, context: context ?? { directory: null, sessionId: null } });
    const reply = await Promise.resolve().then(() => proxyServiceRequest({
      guestId: id, guestName: name, packageRoot, service, granted: capabilityGrants, persistPath, method: 'POST', path: sdk.BROWSER_PROVIDER_PATH,
      body, timeoutMs: timeoutMs ?? limit, responseMax: sdk.BROWSER_PROVIDER_RESPONSE_MAX, idleStopMs: sdk.BROWSER_PROVIDER_IDLE_MS, signal,
    })).catch(error => {
      if (!(error instanceof GuestServiceError)) throw error;
      const { message, status } = failure(name, error.code, error.message);
      throw new BrowserControlError(message, status);
    });
    if (reply.status !== 200) {
      throw new BrowserControlError(`The browser provider "${name}" answered HTTP ${reply.status} instead of a result. Nothing is known about the page.`, 502);
    }
    const result = readResult(reply.body);
    if (!result) {
      throw new BrowserControlError(`The browser provider "${name}" answered something that is not a browser result. Nothing is known about the page.`, 502);
    }
    if (!result.ok) throw new BrowserControlError(result.error, 400);
    return result.data;
  }
  return {
    async request(action, parameters = {}, options = {}) {
      const id = await selected();
      if (!id) return broker.request(action, parameters, options);
      const guest = await Promise.resolve().then(() => findGuest(id)).catch(() => {
        throw new BrowserControlError('OpenChamber could not read the extension catalog, so the action was not run. Try again.', 503);
      });
      if (!isBrowserProviderGuest(guest)) {
        await reset(id, guest?.name ?? id);
        return broker.request(action, parameters, options);
      }
      if (!sdk.BROWSER_CONTROL_ACTIONS.some(known => known === action)) {
        throw new BrowserControlError(
          `The browser provider "${guest.name}" does not offer ${action}; it answers ${sdk.BROWSER_CONTROL_ACTIONS.join(', ')}. Nothing was changed.`, 400);
      }
      return ask(guest, action, parameters, options);
    },
    async handleGuestDeactivated({ guestId, guestName }) {
      try {
        if (await selected() !== guestId) return false;
        await reset(guestId, guestName || guestId);
        return true;
      } catch (error) {
        console.warn('[browser-provider] could not reset the provider after a deactivation:', error instanceof Error ? error.message : error);
        return false;
      }
    },
  };
};
