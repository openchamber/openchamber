import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { isPrivateNetworkHost } from '@/lib/source-control/privateNetworkHost';
import { parseUrlSafely } from '@/lib/url';
import { readConfirmedEnterpriseMode, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useRoutingStore } from '@/stores/useRoutingStore';
import { iconElement } from '../engine/native/dom';

export const LINK_ICON_CLASS = 'me-1 inline-flex size-[18px] items-center justify-center align-middle';
export const TOOL_LINK_ICON_CLASS = 'inline-flex size-[18px] flex-shrink-0 items-center justify-center';

const privateLabel = /^(?:corp|internal|intranet|private|localhost|local|lan|localdomain|home)$/;
const privateSuffix = /\.(?:onion|invalid|test|example|alt|arpa|ts\.net)$/;
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

type LinkIcon = { name: 'github-fill' | 'gitlab' | 'global'; host?: string };

export function linkIcon(href: string): LinkIcon | null {
  const url = parseUrlSafely(href);
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
  const host = url.hostname.replace(/\.$/, '');
  if (host === 'github.com' || host === 'www.github.com' || host === 'gist.github.com') return { name: 'github-fill' };
  if (host === 'gitlab.com' || host === 'www.gitlab.com') return { name: 'gitlab' };
  if (url.username || url.password || host.length > 253 || isPrivateNetworkHost(host)
    || !/\.[a-z]{2,63}$/.test(host) || privateSuffix.test(host)
    || host.split('.').some((label) => !dnsLabel.test(label) || privateLabel.test(label))) {
    return { name: 'global' };
  }
  return { name: 'global', host };
}

const pending = new WeakMap<Element, { host: string; current: () => boolean }>();
let observer: IntersectionObserver | undefined;

async function loadVisible(entries: IntersectionObserverEntry[], source: IntersectionObserver) {
  const visible = entries.filter((entry) => entry.isIntersecting);
  if (!visible.length) return;
  const batch = visible.map(({ target }) => {
    source.unobserve(target);
    return { target, icon: pending.get(target) };
  });
  if (await readConfirmedEnterpriseMode() !== false
    || useEnterprisePolicyStore.getState().enterpriseMode || useRoutingStore.getState().enterpriseMode) return;
  for (const { target, icon } of batch) {
    if (!icon || pending.get(target) !== icon || !target.isConnected || !icon.current()) continue;
    const image = document.createElement('img');
    image.className = 'size-3.5';
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    image.onload = () => {
      if (pending.get(target) === icon && icon.current()) target.replaceChildren(image);
    };
    image.src = `https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&nfrp=2&url=${encodeURIComponent(`https://${icon.host}`)}&size=32`;
  }
}

export function mountLinkIcon(frame: HTMLElement, icon: LinkIcon) {
  frame.replaceChildren(iconElement(icon.name, 'size-3.5 text-foreground'));
  if (!icon.host || !globalThis.IntersectionObserver) return;
  observer ??= new IntersectionObserver(loadVisible);
  pending.set(frame, { host: icon.host, current: captureRuntimeInstance() });
  observer.observe(frame);
  return () => {
    observer?.unobserve(frame);
    pending.delete(frame);
  };
}
