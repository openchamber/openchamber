import { HostRequestError } from '@openchamber/sdk';

import { isDesktopShell } from '@/lib/desktop';
import type { InstalledGuest } from '@/lib/guests/types';
import { isMiniChatWindow } from '@/lib/miniChatWindow';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { getUrlScheme, isExternalHttpUrl, isLoopbackHttpUrl, openConfirmedAppLinkUrl, openExternalUrl } from '@/lib/url';
import { useUIStore } from '@/stores/useUIStore';

type GuestUrlTarget = 'browser-panel' | 'system';

type GuestUrlContext = {
  panelAvailable: boolean;
  directory: string | null;
  linksInPanel: boolean;
};

type ShowTrackerItem = (url: string, directory: string | null) => boolean;

export const guestUrlTarget = (url: string, { panelAvailable, directory, linksInPanel }: GuestUrlContext): GuestUrlTarget => (
  panelAvailable && directory && (linksInPanel || isLoopbackHttpUrl(url)) ? 'browser-panel' : 'system'
);

type GuestUrlSchemeGrant = Pick<InstalledGuest, 'capabilities' | 'urlSchemes'>;

export const grantedUrlSchemes = (guest: GuestUrlSchemeGrant): string[] => (
  guest.capabilities.granted.includes('urlSchemes') ? guest.urlSchemes ?? [] : []
);

const openGuestAppUrl = (url: string, guest: GuestUrlSchemeGrant): Promise<boolean> => {
  const scheme = getUrlScheme(url);
  if (!scheme || !grantedUrlSchemes(guest).includes(scheme)) {
    throw new HostRequestError('NOT_GRANTED', `Opening ${scheme ?? 'this'}: links is not approved. List the scheme in contributes.urlSchemes.`);
  }
  return openConfirmedAppLinkUrl(url);
};

export const openGuestUrl = async (url: string, directory: string | null, supported: boolean, guest?: GuestUrlSchemeGrant): Promise<boolean> => {
  const scheme = getUrlScheme(url);
  if (guest && scheme !== 'http' && scheme !== 'https') return openGuestAppUrl(url, guest);
  const { openLinksInBrowserPanel, openContextPreview } = useUIStore.getState();
  const target = guestUrlTarget(url, {
    panelAvailable: supported && isDesktopShell(),
    directory,
    linksInPanel: openLinksInBrowserPanel,
  });
  if (target === 'browser-panel' && directory) {
    openContextPreview(directory, url);
    return true;
  }
  return openExternalUrl(url, { system: true });
};

const PRIVATE_NAME = /(?:^|\.)(?:localhost|localdomain|local|lan|home|internal|intranet|corp|private|home\.arpa|ts\.net)$/;

const hostNameOf = (url: string): string => new URL(url, window.location.href).hostname.replace(/\.$/, '');

const isPublicSite = (url: string): boolean => {
  if (!isExternalHttpUrl(url)) return false;
  const host = hostNameOf(url);
  return /\.[a-z][a-z0-9-]*$/.test(host) && !PRIVATE_NAME.test(host)
    && host !== hostNameOf('') && host !== hostNameOf(getRuntimeApiBaseUrl());
};

export const openMachineUrl = async (url: string, directory: string | null): Promise<boolean> => {
  if (isLoopbackHttpUrl(url)) {
    if (!directory || isMiniChatWindow() || isMobileSurfaceRuntime()) return false;
    useUIStore.getState().openContextPreview(directory, url);
    return true;
  }
  return isPublicSite(url) && openGuestUrl(url, directory, !isMobileSurfaceRuntime());
};

export const openGuestLink = async (
  url: string,
  directory: string | null,
  supported: boolean,
  showTrackerItem: ShowTrackerItem,
  guest?: GuestUrlSchemeGrant,
): Promise<boolean> => {
  if (useUIStore.getState().openTrackerLinksOnBoard && !isMiniChatWindow() && showTrackerItem(url, directory)) return true;
  return openGuestUrl(url, directory, supported, guest);
};
