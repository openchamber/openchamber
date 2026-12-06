import http from 'node:http';
import https from 'node:https';
import { isIPv4 } from 'node:net';

import { WebSocket, type ClientOptions } from 'ws';

import { resolveOutboundProxyEnv } from '../outbound-proxy.js';

const ipv4ToInt = (ip: string) => ip.split('.').reduce((total, part) => total * 256 + Number(part), 0);

export const relayDialBypassesProxy = (url: string, noProxy: string) => {
  const parsed = new URL(url);
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '::1' || (isIPv4(host) && host.startsWith('127.'))) return true;
  const hostWithPort = `${host}:${parsed.port || (parsed.protocol === 'wss:' ? '443' : '80')}`;
  return noProxy.split(',').some((raw) => {
    const entry = raw.trim().toLowerCase();
    if (entry === '*' || entry === host || entry === hostWithPort) return true;
    if (entry.startsWith('.') && (host === entry.slice(1) || host.endsWith(entry))) return true;
    if (entry.startsWith('*.') && host.endsWith(entry.slice(1))) return true;
    if (!entry.includes('-') || !isIPv4(host)) return false;
    const [start = '', end = ''] = entry.split('-').map((part) => part.trim());
    return isIPv4(start) && isIPv4(end) && ipv4ToInt(host) >= ipv4ToInt(start) && ipv4ToInt(host) <= ipv4ToInt(end);
  });
};

export const openRelaySocket = (url: string) => {
  const proxyEnv = resolveOutboundProxyEnv(process.env);
  const secure = url.startsWith('wss:');
  const proxyUrl = secure ? proxyEnv?.HTTPS_PROXY : proxyEnv?.HTTP_PROXY;
  if (!proxyEnv || !proxyUrl || relayDialBypassesProxy(url, proxyEnv.NO_PROXY)) return new WebSocket(url);
  if (process.versions.bun) {
    const options: ClientOptions & { proxy: string } = { proxy: proxyUrl };
    return new WebSocket(url, options);
  }
  return new WebSocket(url, { agent: secure ? https.globalAgent : http.globalAgent });
};
