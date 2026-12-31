import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import { TUNNEL_MODE_SERVE, TUNNEL_PROVIDER_TAILSCALE } from '../tunnels/types.js';
import type * as API from '../../../contracts/lib/trackers/session-origin.js';
export type { ActiveTunnelReader, PublicSessionOriginResolver } from '../../../contracts/lib/trackers/session-origin.js';

const origin = binding<(url: URL, checkPublic: boolean, excluded?: string) => string>('tracker.origin');
function parse(value: string | null | undefined, checkPublic = false, excluded?: string) {
  if (!isString(value)) return '';
  const url = URL.parse(value.trim());
  return url ? origin(url, checkPublic, excluded) : '';
}
export const readSessionOrigin: typeof API.readSessionOrigin = value => isString(value) ? parse(value) : '';
export const isPublicSessionOrigin: typeof API.isPublicSessionOrigin = value => !!parse(value, true);
export const buildSessionStatusComment = binding<typeof API.buildSessionStatusComment>('tracker.comment');
export const buildSessionOpenUrl: typeof API.buildSessionOpenUrl = (id, value) => {
  const base = parse(value);
  return base ? `${base}/?session=${encodeURIComponent(isString(id) ? id.trim() : '')}` : '';
};
function excluded(read?: API.ActiveTunnelReader) {
  const tunnel = read?.();
  return tunnel?.provider === TUNNEL_PROVIDER_TAILSCALE && tunnel.mode === TUNNEL_MODE_SERVE ? parse(tunnel.url) : '';
}
export const resolveEffectiveSessionOrigin: typeof API.resolveEffectiveSessionOrigin = async (client, resolve, read) => {
  const privateOrigin = excluded(read);
  const direct = parse(client, true, privateOrigin);
  if (direct) return direct;
  const fallback = privateOrigin && parse(client) === privateOrigin ? '' : client;
  try { return parse(await resolve?.(), true, privateOrigin) || fallback; }
  catch { return fallback; }
};
export const createServerPublicOriginResolver: typeof API.createServerPublicOriginResolver =
  ({ env = process.env, getActiveTunnel, readSettings }) => async () => {
    const privateOrigin = excluded(getActiveTunnel);
    const configured = env.OPENCHAMBER_PUBLIC_ORIGIN;
    const tunnel = getActiveTunnel?.()?.url;
    const direct = parse(configured, true, privateOrigin) || parse(tunnel, true, privateOrigin);
    if (direct) return direct;
    try { return parse(readSessionOrigin((await readSettings?.())?.publicOrigin), true, privateOrigin) || null; }
    catch { return null; }
  };
