import type { IncomingHttpHeaders } from 'http';
import net from 'net';

import { hasRelayProvenance } from '../relay/provenance.js';

type AddressRequest = {
  ip?: string | undefined;
  headers?: IncomingHttpHeaders | undefined;
  socket?: { remoteAddress?: string | null | undefined } | undefined;
};

const RELAY_RATE_LIMIT_KEY = 'relay';

const isLoopbackAddress = (address: string) => (
  address === '::1'
  || address.startsWith('127.')
);

const withoutMappedPrefix = (address: string) => (
  address.startsWith('::ffff:') && address.includes('.') ? address.slice(7) : address
);

const normalizeAddress = (address: string | null | undefined) => withoutMappedPrefix((address ?? '').trim().toLowerCase());

let trustedProxySource: string | null = null;
let trustedProxies = new net.BlockList();

const configuredProxies = () => {
  const source = process.env.OPENCHAMBER_TRUSTED_PROXIES ?? '';
  if (source === trustedProxySource) return trustedProxies;
  const list = new net.BlockList();
  for (const entry of source.split(',')) {
    const [address = '', prefix] = entry.trim().split('/');
    const normalized = normalizeAddress(address);
    const family = net.isIP(normalized);
    if (!family) continue;
    const type = family === 6 ? 'ipv6' : 'ipv4';
    if (prefix === undefined) {
      list.addAddress(normalized, type);
    } else if (/^\d+$/.test(prefix) && Number(prefix) <= (family === 6 ? 128 : 32)) {
      list.addSubnet(normalized, Number(prefix), type);
    }
  }
  trustedProxySource = source;
  trustedProxies = list;
  return list;
};

const isTrustedProxy = (address: string) => {
  if (isLoopbackAddress(address)) return true;
  const family = net.isIP(address);
  return family !== 0 && configuredProxies().check(address, family === 6 ? 'ipv6' : 'ipv4');
};

const firstHeader = (value: string | string[] | undefined) => (Array.isArray(value) ? value.join(',') : value ?? '');

const FORWARDING_HEADERS = new Set(['forwarded', 'x-real-ip', 'cf-connecting-ip', 'true-client-ip']);

export const isForwardingHeader = (name: string) => {
  const header = name.toLowerCase();
  return FORWARDING_HEADERS.has(header) || header.startsWith('x-forwarded-');
};

const isForwarded = (headers: IncomingHttpHeaders | undefined) => Object.keys(headers ?? {}).some(isForwardingHeader);

const hostnameOf = (value: string) => {
  try {
    return new URL(`http://${value}`).hostname;
  } catch {
    return null;
  }
};

export const isLoopbackHostHeader = (value: string | undefined) => {
  const hostname = value ? hostnameOf(value) : null;
  if (hostname === null) return false;
  if (hostname === 'localhost' || hostname === '[::1]') return true;
  return net.isIPv4(hostname) && hostname.startsWith('127.');
};

// external: https://www.rfc-editor.org/rfc/rfc7239#section-4 — quoted values may hold , ; = and escaped quotes
const splitOutsideQuotes = (value: string, separator: string) => {
  const parts: string[] = [];
  let part = '';
  let quoted = false;
  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);
    if (quoted && char === '\\') {
      part += value.slice(index, index + 2);
      index += 1;
    } else if (!quoted && char === separator) {
      parts.push(part);
      part = '';
    } else {
      if (char === '"') quoted = !quoted;
      part += char;
    }
  }
  parts.push(part);
  return quoted ? null : parts;
};

const unquote = (value: string) => /^"(.*)"$/s.exec(value)?.[1]?.replace(/\\(.)/gs, '$1') ?? value;

const standardProtocols = (header: string) => (splitOutsideQuotes(header, ',') ?? ['']).map((hop) => {
  const protocols = (splitOutsideQuotes(hop, ';') ?? [])
    .filter((pair) => /^\s*proto\s*=/i.test(pair))
    .map((pair) => unquote(pair.slice(pair.indexOf('=') + 1).trim()));
  return protocols.length === 1 ? protocols[0] ?? '' : '';
});

const forwardedProtocols = (headers: IncomingHttpHeaders | undefined) => {
  const legacy = firstHeader(headers?.['x-forwarded-proto']);
  const standard = firstHeader(headers?.forwarded);
  const protocols = [
    ...(legacy ? legacy.split(',') : []),
    ...(standard ? standardProtocols(standard) : []),
  ];
  return protocols.length > 0 ? protocols : [''];
};

export const isSameMachineRequest = (req: AddressRequest) => (
  isLoopbackAddress(normalizeAddress(req.socket?.remoteAddress))
  && !isForwarded(req.headers)
  && isLoopbackHostHeader(req.headers?.host)
);

export const isSecureOrLocalConnection = (req: AddressRequest & { socket?: { encrypted?: boolean } | undefined }) => {
  if (req.socket?.encrypted === true) return true;
  const peer = normalizeAddress(req.socket?.remoteAddress);
  if (isLoopbackAddress(peer) && hasRelayProvenance(req)) return true;
  if (!isTrustedProxy(peer)) return false;
  if (!isForwarded(req.headers)) return isLoopbackAddress(peer) && isLoopbackHostHeader(req.headers?.host);
  return forwardedProtocols(req.headers).every((proto) => proto.trim().toLowerCase() === 'https');
};

export const rateLimitKey = (req: AddressRequest, noIpFallback: string) => {
  const peer = normalizeAddress(req.socket?.remoteAddress);
  if (!peer) {
    return normalizeAddress(req.ip) || noIpFallback;
  }
  if (isLoopbackAddress(peer) && hasRelayProvenance(req)) {
    return RELAY_RATE_LIMIT_KEY;
  }
  const forwarded = firstHeader(req.headers?.['x-forwarded-for']).split(',').map(normalizeAddress).reverse();
  let client = peer;
  for (const hop of forwarded) {
    if (!isTrustedProxy(client) || !net.isIP(hop)) break;
    client = hop;
  }
  return client;
};
