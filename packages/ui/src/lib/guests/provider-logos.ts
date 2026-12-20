import React from 'react';

import { useRuntimeObjectUrl, type RuntimeObjectUrl } from '@/lib/runtimeObjectUrl';
import { machinePluginOf, pluginModeFromId } from '@/lib/surfaces/modes';

import { isGuestActive } from './capabilities.ts';
import { loadMachineGuestLogo } from './machine-client.ts';
import { useGuestsHere } from './machine-scope-context.ts';
import { useGuestsStore } from './store.ts';
import type { InstalledGuest } from './types.ts';

type LogoTheme = 'light' | 'dark';

type GuestProviderLogo = {
  path: string;
  isSvg: boolean;
  version: string;
  load?: (theme: LogoTheme) => Promise<Response>;
};

const NO_LOGOS: ReadonlyMap<string, GuestProviderLogo> = new Map();

export const compileGuestProviderLogos = (guests: readonly InstalledGuest[]): ReadonlyMap<string, GuestProviderLogo> => {
  const logos = new Map<string, GuestProviderLogo>();
  for (const guest of guests) {
    if (!isGuestActive(guest) || !guest.providerLogos) continue;
    const machine = machinePluginOf(pluginModeFromId(guest.id));
    for (const [providerId, file] of Object.entries(guest.providerLogos)) {
      if (logos.has(providerId)) continue;
      logos.set(providerId, {
        path: `/api/guests/${guest.id}/${file.split('/').map(encodeURIComponent).join('/')}`,
        isSvg: file.toLowerCase().endsWith('.svg'),
        version: `${guest.version ?? ''}.${guest.revision ?? 0}`,
        ...(machine && { load: (theme) => loadMachineGuestLogo(machine.nodeId, machine.guestId, file, theme) }),
      });
    }
  }
  return logos.size > 0 ? logos : NO_LOGOS;
};

const compiledLogos = new WeakMap<readonly InstalledGuest[], ReadonlyMap<string, GuestProviderLogo>>();

const logosForCatalog = (guests: readonly InstalledGuest[]): ReadonlyMap<string, GuestProviderLogo> => {
  const known = compiledLogos.get(guests);
  if (known) return known;
  const logos = compileGuestProviderLogos(guests);
  compiledLogos.set(guests, logos);
  return logos;
};

const firstLogo = (guests: readonly InstalledGuest[], ids: readonly string[]): GuestProviderLogo | null => {
  const logos = logosForCatalog(guests);
  for (const id of ids) {
    const logo = logos.get(id);
    if (logo) return logo;
  }
  return null;
};

export const guestProviderLogoOf = (ids: readonly string[]): GuestProviderLogo | null => (
  firstLogo(useGuestsStore.getState().guests, ids)
);

export const useGuestProviderLogo = (ids: readonly string[]): GuestProviderLogo | null => firstLogo(useGuestsHere(), ids);

export const useGuestProviderLogoUrl = (logo: GuestProviderLogo | null, themeVariant: LogoTheme): RuntimeObjectUrl => {
  const query = logo
    ? new URLSearchParams(logo.isSvg ? { v: logo.version, theme: themeVariant } : { v: logo.version }).toString()
    : '';
  const loadLogo = logo?.load;
  const load = React.useMemo(() => loadLogo && (() => loadLogo(themeVariant)), [loadLogo, themeVariant]);
  return useRuntimeObjectUrl(logo?.path ?? null, query, load);
};
