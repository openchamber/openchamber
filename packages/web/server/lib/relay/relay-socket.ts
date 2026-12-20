import http from 'node:http';
import https from 'node:https';
import { isIPv4, isIPv6 } from 'node:net';

import { WebSocket, type ClientOptions } from 'ws';

import { resolveOutboundProxyEnv } from '../outbound-proxy.js';

const ipv4ToInt = (ip: string) => ip.split('.').reduce((total, part) => total * 256 + Number(part), 0);

interface BypassEntry {
  host: string;
  port: string | null;
}

const BRACKETED = /^\[([^\]]+)\](?::(\d+))?$/;

const canonicalIPv6 = (address: string) => {
  if (!isIPv6(address)) return address;
  return URL.parse(`http://[${address}]`)?.hostname.slice(1, -1) ?? null;
};

const parseBypassEntry = (entry: string): BypassEntry | null => {
  const bracketed = BRACKETED.exec(entry);
  if (bracketed) {
    const host = canonicalIPv6(bracketed[1] ?? '');
    return host === null ? null : { host, port: bracketed[2] ?? null };
  }
  if (isIPv6(entry)) {
    const host = canonicalIPv6(entry);
    return host === null ? null : { host, port: null };
  }
  const separator = entry.lastIndexOf(':');
  if (separator === -1 || !/^\d+$/.test(entry.slice(separator + 1))) return { host: entry, port: null };
  return { host: entry.slice(0, separator), port: entry.slice(separator + 1) };
};

const hostMatches = (host: string, pattern: string) => {
  if (pattern === '*' || pattern === host) return true;
  if (pattern.startsWith('.') && (host === pattern.slice(1) || host.endsWith(pattern))) return true;
  if (pattern.startsWith('*.') && host.endsWith(pattern.slice(1))) return true;
  if (!pattern.includes('-') || !isIPv4(host)) return false;
  const [start = '', end = ''] = pattern.split('-').map((part) => part.trim());
  return isIPv4(start) && isIPv4(end) && ipv4ToInt(host) >= ipv4ToInt(start) && ipv4ToInt(host) <= ipv4ToInt(end);
};

export const relayDialBypassesProxy = (url: string, noProxy: string) => {
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '::1' || (isIPv4(host) && host.startsWith('127.'))) return true;
  const port = parsed.port || (parsed.protocol === 'wss:' ? '443' : '80');
  return noProxy.split(',').some((raw) => {
    const entry = raw.trim().toLowerCase();
    if (!entry) return false;
    const parsedEntry = parseBypassEntry(entry);
    if (parsedEntry === null) return false;
    return (parsedEntry.port === null || parsedEntry.port === port) && hostMatches(host, parsedEntry.host);
  });
};

export const openOutboundWebSocket = (url: string, protocols: string[] = []) => {
  const proxyEnv = resolveOutboundProxyEnv(process.env);
  const secure = url.startsWith('wss:');
  const proxyUrl = secure ? proxyEnv?.HTTPS_PROXY : proxyEnv?.HTTP_PROXY;
  if (!proxyEnv || !proxyUrl || relayDialBypassesProxy(url, proxyEnv.NO_PROXY)) return new WebSocket(url, protocols);
  if (process.versions.bun) {
    const options: ClientOptions & { proxy: string } = { proxy: proxyUrl };
    return new WebSocket(url, protocols, options);
  }
  return new WebSocket(url, protocols, { agent: secure ? https.globalAgent : http.globalAgent });
};

export const openRelaySocket = (url: string) => openOutboundWebSocket(url);
