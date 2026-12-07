import { isDesktopLocalOriginActive, isDesktopShell } from '@/lib/desktop';
import type { I18nKey } from '@/lib/i18n';
import type { Machine } from '@/lib/locations/nodes-api';
import { isCapacitorApp } from '@/lib/platform';

type Translate = (key: I18nKey, params?: Record<string, string | number>) => string;
type Route = Machine['routes'][number];

const IPV4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/;

const privateIpv4 = (host: string) => {
  const match = IPV4.exec(host);
  if (!match) return null;
  const [a, b] = [Number(match[1]), Number(match[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ? match : null;
};

const isLoopback = (host: string) => host === 'localhost' || host === 'localhost.' || host === '[::1]'
  || (host.startsWith('127.') && IPV4.test(host));

const isLinkLocal = (host: string) => (host.startsWith('169.254.') && IPV4.test(host)) || /^\[fe[89ab][0-9a-f]:/.test(host);

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

const isPrivateAddress = (url: string) => {
  const host = hostOf(url);
  return host !== null && (isLoopback(host) || privateIpv4(host) !== null || host.endsWith('.local') || host.endsWith('.lan'));
};

export const browserCanOpen = (url: string, browserHost: string) => {
  const host = hostOf(url);
  if (host === null) return false;
  if (isLoopback(host)) {
    if (isDesktopShell()) return isDesktopLocalOriginActive();
    return !isCapacitorApp() && isLoopback(browserHost);
  }
  return !isLinkLocal(host);
};

const routeWord = (route: Route): I18nKey => {
  if (route.kind === 'ssh') return 'settings.machines.reachedBy.ssh';
  if (route.kind === 'relay') return 'settings.machines.reachedBy.relay';
  return route.url && isPrivateAddress(route.url) ? 'settings.machines.reachedBy.network' : 'settings.machines.reachedBy.address';
};

export const machineDetails = (machine: Machine, t: Translate) => {
  const online = machine.reach === 'online';
  const active = online ? machine.routes.find((route) => route.kind === machine.route) : undefined;
  const words = [...new Set((active ? [active] : machine.routes).map((route) => t(routeWord(route))))];
  const slots = online && machine.auto && machine.slots
    ? machine.slots.free === 0
      ? t('settings.machines.slots.noneFree')
      : t(machine.slots.free === 1 ? 'settings.machines.slots.canRunOne' : 'settings.machines.slots.canRunMany', { count: machine.slots.free })
    : null;
  const baseParts = [...words, machine.last?.version].filter(Boolean);
  return {
    text: [...baseParts, slots].filter(Boolean).join(' · '),
    compactText: baseParts.join(' · '),
    title: machine.routes.map((route) => `${t(routeWord(route))}: ${route.label}`).join('\n'),
  };
};

type MachineNotice = 'offline' | 'revoked' | 'account-access-revoked' | null;

export const machineNotice = (machine: Machine | null): MachineNotice => {
  if (!machine || machine.removal === 'pending') return null;
  if (machine.errorCode === 'account_access_revoked') return 'account-access-revoked';
  if (!machine.linked) return null;
  if (machine.reach === 'refused' && machine.errorCode === 'node_refused') return 'revoked';
  if (machine.reach === 'unreachable' && machine.errorCode !== 'ssh_not_connected') return 'offline';
  return null;
};

export const visibleProjects = (machine: Machine) => {
  const kept = new Set(machine.satellite.map((project) => project.identity));
  return (machine.projects ?? []).filter((project) => !project.identity || !kept.has(project.identity));
};
