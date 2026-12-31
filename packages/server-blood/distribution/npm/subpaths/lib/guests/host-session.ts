import { resolveIntegrationAuth } from '@openchamber/sdk';
import { GuestOAuthError, toPublicGuestAuth } from './oauth.js';
import type * as API from '../../../contracts/lib/guests/host-session.js';

type Integration = Parameters<typeof API.resolveHostAccessToken>[0];
type Trackers = Parameters<typeof API.resolveHostAccessToken>[1];
async function host(integration: Integration, trackers: Trackers) {
  if (!trackers || resolveIntegrationAuth(integration ?? {}) !== 'host') return null;
  const provider = integration?.host?.provider;
  if (!provider) return null;
  const descriptor = trackers.descriptor(provider);
  if (!descriptor?.capabilities.hostAccess) return null;
  const access = (await trackers.implementation(provider))?.hostAccess;
  return access ? { name: descriptor.name, access } : null;
}
export const toGuestAuthResponse: typeof API.toGuestAuthResponse = async (integration, stored, trackers, sections) => {
  const result = toPublicGuestAuth(stored, integration, sections);
  const instance = await host(integration, trackers);
  if (!instance) return result;
  const { connected, label } = await instance.access.account();
  return { ...result, connected, account: label, hasClient: true };
};
export const startHostGuestAuthorization: typeof API.startHostGuestAuthorization = async (integration, trackers) => {
  let name = 'the host sign-in';
  try {
    const instance = await host(integration, trackers);
    if (!instance) return null;
    name = instance.name ?? name;
    return await instance.access.start();
  } catch (error) {
    if (error instanceof GuestOAuthError) throw error;
    throw new GuestOAuthError(error instanceof Error ? error.message : `Could not start ${name}.`, 'HOST_AUTH_FAILED');
  }
};
export const disconnectHostGuest: typeof API.disconnectHostGuest = async (integration, trackers) => {
  const instance = await host(integration, trackers);
  if (!instance) return false;
  await instance.access.disconnect();
  return true;
};
export const resolveHostAccessToken: typeof API.resolveHostAccessToken = async (integration, trackers) => {
  const instance = await host(integration, trackers).catch(() => null);
  return instance ? instance.access.accessToken() : null;
};
