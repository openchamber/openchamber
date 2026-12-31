import { BlockList, isIP, isIPv4 } from 'node:net';
import { binding } from '../../native.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import type * as Address from '../../../contracts/lib/security/client-address.js';

export const isForwardingHeader = binding<typeof Address.isForwardingHeader>('origin.forwarded');
const secureProtocols = binding<(legacy: string, standard: string) => boolean>('origin.protocols');
const loopback = (value: string) => value === '::1' || value.startsWith('127.');
const address = (value?: string | null) => (value ?? '').trim().toLowerCase().replace(/^::ffff:(?=.*\.)/, '');
const header = (value?: string | string[]) => Array.isArray(value) ? value.join(',') : value ?? '';

let proxies: { source: string; list: BlockList } | undefined;
function trusted(peer: string) {
  if (loopback(peer)) return true;
  const family = isIP(peer);
  if (!family) return false;
  const source = process.env.OPENCHAMBER_TRUSTED_PROXIES ?? '';
  if (source !== proxies?.source) {
    const list = new BlockList();
    for (const entry of source.split(',')) {
      const [raw, bits] = entry.trim().split('/');
      const ip = address(raw);
      const version = isIP(ip);
      if (!version) continue;
      const type = version === 6 ? 'ipv6' : 'ipv4';
      if (bits === undefined) list.addAddress(ip, type);
      else if (/^\d+$/.test(bits) && Number(bits) <= (version === 6 ? 128 : 32)) list.addSubnet(ip, Number(bits), type);
    }
    proxies = { source, list };
  }
  return proxies.list.check(peer, family === 6 ? 'ipv6' : 'ipv4');
}

export const isLoopbackHostHeader: typeof Address.isLoopbackHostHeader = value => {
  if (!value) return false;
  try {
    const host = new URL(`http://${value}`).hostname;
    return host === 'localhost' || host === '[::1]' || (isIPv4(host) && loopback(host));
  } catch {
    return false;
  }
};

export const isSameMachineRequest: typeof Address.isSameMachineRequest = req =>
  loopback(address(req.socket?.remoteAddress)) && !Object.keys(req.headers ?? {}).some(isForwardingHeader)
    && isLoopbackHostHeader(req.headers?.host);

export const isSecureOrLocalConnection: typeof Address.isSecureOrLocalConnection = req => {
  if (req.socket?.encrypted === true) return true;
  const peer = address(req.socket?.remoteAddress);
  if (loopback(peer) && hasRelayProvenance(req)) return true;
  if (!trusted(peer)) return false;
  if (!Object.keys(req.headers ?? {}).some(isForwardingHeader)) return loopback(peer) && isLoopbackHostHeader(req.headers?.host);
  return secureProtocols(header(req.headers?.['x-forwarded-proto']).toLowerCase(), header(req.headers?.forwarded).toLowerCase());
};

export const rateLimitKey: typeof Address.rateLimitKey = (req, fallback) => {
  let peer = address(req.socket?.remoteAddress);
  if (!peer) return address(req.ip) || fallback;
  if (loopback(peer) && hasRelayProvenance(req)) return 'relay';
  for (const item of header(req.headers?.['x-forwarded-for']).split(',').reverse()) {
    const hop = address(item);
    if (!trusted(peer) || !isIP(hop)) break;
    peer = hop;
  }
  return peer;
};
