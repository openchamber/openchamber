import http from 'node:http';
import https from 'node:https';
import { isIPv6 } from 'node:net';
import { WebSocket } from 'ws';
import { resolveOutboundProxyEnv } from '../outbound-proxy.js';
import { binding } from '../../native.js';

type Entry = { host: string; port: string };
const bypass = binding<(host: string, port: string, entries: Entry[]) => boolean>('account.proxyBypass');

// A scoped address such as fe80::1%en0 cannot appear in a URL, so it never matches a relay.
function entry(value: string): Entry | null {
  const raw = value.trim().toLowerCase();
  const match = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw) ?? (!isIPv6(raw) && /^(.*):(\d+)$/.exec(raw));
  const address = match ? match[1] : raw;
  const host = isIPv6(address) ? URL.parse(`http://[${address}]`)?.hostname.slice(1, -1) : address;
  return host === undefined ? null : { host, port: match ? match[2] ?? '' : '' };
}

export function relayDialBypassesProxy(url: string, noProxy: string) {
  const target = new URL(url);
  return bypass(target.hostname.replace(/^\[|\]$/g, '').toLowerCase(), target.port || (target.protocol === 'wss:' ? '443' : '80'),
    noProxy.split(',').filter(value => value.trim()).map(entry).filter(value => value !== null));
}

export function openOutboundWebSocket(url: string, protocols: string[] = []) {
  const env = resolveOutboundProxyEnv(process.env);
  const secure = url.startsWith('wss:');
  const proxy = secure ? env?.HTTPS_PROXY : env?.HTTP_PROXY;
  if (!env || !proxy || relayDialBypassesProxy(url, env.NO_PROXY)) return new WebSocket(url, protocols);
  const options = process.versions.bun ? { proxy } : { agent: secure ? https.globalAgent : http.globalAgent };
  return new WebSocket(url, protocols, options);
}

export const openRelaySocket = (url: string) => openOutboundWebSocket(url);
