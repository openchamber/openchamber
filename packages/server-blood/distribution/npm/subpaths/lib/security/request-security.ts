import { binding } from '../../native.js';
import { sessionCookieNameForRequest } from '../ui-auth/session-cookie.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { PREVIEW_HOSTNAME } from '../nodes/preview-host.js';
import { readAdvertisedLanUrl } from './bind-host.js';
import { guardServerHosts } from './host-guard.js';
import type * as Security from '../../../contracts/lib/security/request-security.js';
export type { SecurityRequest, RequestOriginChecker, RequestSecurityDependencies, PublicOriginSettings } from '../../../contracts/lib/security/request-security.js';

const dev = binding<(origin: string, preview: string) => boolean>('origin.dev');
const allowed = binding<(origin: string, protocol?: string, host?: string) => boolean>('origin.allowed');
const frames = binding<(dev: boolean, extra: string[]) => string>('origin.frames');
const cors = binding<(origin: string, dev: boolean, names?: string[]) => Record<string, string> | null>('origin.cors');
export const allowsLocalDevOrigins = binding<typeof Security.allowsLocalDevOrigins>('origin.devEnabled');
export const isLocalDevClientOrigin = (origin: string) => dev(String(origin), PREVIEW_HOSTNAME);
const first = (value?: string | string[]) => Array.isArray(value) ? value[0] : value ?? '';
const segment = (value: string) => value.split(',')[0]?.trim() ?? '';
const text = (value?: string | string[]) => typeof value === 'string' ? value.trim() : '';
export const isOpaqueOriginRequest: typeof Security.isOpaqueOriginRequest = req =>
  String(first(req?.headers?.origin) ?? '').trim() === 'null';
export const needsSocketAuth: typeof Security.needsSocketAuth = (enabled, req) => enabled === true || hasRelayProvenance(req);
export const isPasswordlessSocketOriginAllowed: typeof Security.isPasswordlessSocketOriginAllowed = async (req, check) =>
  !String(first(req?.headers?.origin) ?? '').trim() || !!await check(req);
export const buildFrameAncestorsPolicy: typeof Security.buildFrameAncestorsPolicy = ({ allowLocalDevOrigins = false, extra = '' } = {}) =>
  frames(allowLocalDevOrigins, String(extra).split(/[\s,]+/));
export const resolveClientCorsHeaders: typeof Security.resolveClientCorsHeaders = ({ headers }, { allowLocalDevOrigins = false } = {}) => {
  const origin = typeof headers.origin === 'string' ? headers.origin : '';
  const raw = headers['access-control-request-headers'];
  const names = typeof raw === 'string' ? raw.split(',').map(name => name.replace(/^[ \t]+|[ \t]+$/g, '')) : undefined;
  return cors(origin, allowLocalDevOrigins && isLocalDevClientOrigin(origin), names);
};

type Runtime = ReturnType<typeof Security.createRequestSecurityRuntime>;
const getUiSessionTokenFromRequest: Runtime['getUiSessionTokenFromRequest'] = req => {
  const cookies = req?.headers?.cookie;
  if (!cookies || typeof cookies !== 'string') return null;
  const expected = sessionCookieNameForRequest(req);
  for (const part of cookies.split(';')) {
    const [key, ...rest] = part.split('=');
    if (key?.trim() !== expected) continue;
    const raw = rest.join('=').trim();
    try { return decodeURIComponent(raw); } catch { return raw || null; }
  }
  return null;
};

const statuses = new Map([[400, 'Bad Request'], [401, 'Unauthorized'], [403, 'Forbidden'], [404, 'Not Found'], [500, 'Internal Server Error']]);
const rejectWebSocketUpgrade: Runtime['rejectWebSocketUpgrade'] = (socket, code, reason) => {
  if (!socket || socket.destroyed) return;
  const body = Buffer.from(reason?.trim() || 'Bad Request');
  try {
    socket.write(`HTTP/1.1 ${code} ${statuses.get(code) ?? 'Bad Request'}\r\nConnection: close\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.length}\r\n\r\n`);
    socket.write(body);
  } catch {
  }
  try { socket.destroy(); } catch { return; }
};

export const createRequestSecurityRuntime: typeof Security.createRequestSecurityRuntime = ({ readSettingsFromDiskMigrated, allowLocalDevOrigins }) => ({
  getUiSessionTokenFromRequest,
  rejectWebSocketUpgrade,
  async isRequestOriginAllowed({ headers, socket }) {
    const origin = text(headers.origin);
    if (!origin) return false;
    if (allowed(origin) || (allowLocalDevOrigins && isLocalDevClientOrigin(origin))) return true;
    let url;
    try { url = new URL(origin); } catch { return false; }
    const forwarded = headers['x-forwarded-host'];
    const host = segment(first(forwarded)!) || first(headers.host)!.trim();
    if (host && host.toLowerCase() === url.host.toLowerCase()) return true;
    const proto = segment(text(headers['x-forwarded-proto'])).toLowerCase() || (socket?.encrypted ? 'https' : 'http');
    const candidate = segment(text(forwarded)) || text(headers.host);
    let configured;
    try {
      const settings = await readSettingsFromDiskMigrated();
      if (typeof settings?.publicOrigin === 'string' && settings.publicOrigin.trim()) configured = new URL(settings.publicOrigin.trim()).origin;
    } catch {
    }
    return configured === url.origin || (!!candidate && candidate.toLowerCase() === url.host.toLowerCase()) ||
      allowed(url.origin, proto, candidate);
  },
  guardPasswordlessHosts(server, hasUiPassword) {
    const lan = readAdvertisedLanUrl(process.env, { warn: () => undefined });
    return guardServerHosts(server, {
      isActive: () => !hasUiPassword(), trustedHostnames: new Set(lan ? [new URL(lan).hostname] : []),
      rejectUpgrade: rejectWebSocketUpgrade,
    });
  },
});
