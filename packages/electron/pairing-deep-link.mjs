import { connectLinkHeadersI18n } from '../ui/src/lib/i18n/messages/connect-link-headers.i18n.ts';
import { normalizePairingCandidate, pairingConnectOrder } from '../ui/src/lib/pairingCandidates.ts';
import { maskedPairingHeaderLines, pairingHeaderOrigin, pairingHeadersSchema } from '../ui/src/lib/pairingHeaders.ts';
const decodePayload = (value) => {
  if (!value) return null;
  try {
    const payload = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    return payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  } catch {
    return null;
  }
};

const readText = (value) => (typeof value === 'string' ? value.trim() : '');

const MAX_ADDRESSES = 16;
const MAX_ADDRESS_LENGTH = 256;
const MAX_LINE_LENGTH = 120;

const readLine = (value) => readText(value).replace(/[\s\p{C}]+/gu, ' ').trim().slice(0, MAX_LINE_LENGTH);

const linkOf = (payload) => `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;

const addressOf = (candidate) => (candidate.type === 'relay'
  ? `relay://${encodeURIComponent(candidate.serverId)} (${candidate.relayUrl})`
  : candidate.url);

/**
 * @returns {{ label: string, fingerprint: string, addresses: string[], headerNames: string[], link: string } | null}
 * `addresses` holds every address the renderer may connect to, in the order it tries them. `link` is
 * rebuilt from what was read here, because the renderer may decode the original text differently.
 */
export const parsePairingDeepLink = (raw, { protocol = 'openchamber', now = Date.now() } = {}) => {
  let url;
  try {
    url = new URL(readText(raw));
  } catch {
    return null;
  }
  if (url.protocol !== `${protocol}:` || url.hostname !== 'connect' || url.searchParams.get('v') !== '2') return null;
  const payload = decodePayload(readText(url.searchParams.get('p')));
  if (!payload || payload.v !== 2) return null;
  if (!readText(payload.pairingId) || !readText(payload.secret)) return null;
  const expiresAt = readText(payload.expiresAt);
  if (expiresAt) {
    const expiresTime = Date.parse(expiresAt);
    if (!Number.isFinite(expiresTime) || expiresTime <= now) return null;
  }
  const routes = (Array.isArray(payload.candidates) ? payload.candidates : [])
    .map(normalizePairingCandidate)
    .filter((candidate) => candidate !== null);
  const headers = pairingHeadersSchema.safeParse(payload.headers);
  const origin = headers.data ? pairingHeaderOrigin(routes) : null;
  if (!headers.success || origin?.ok === false) return null;
  const addresses = origin ? [origin.origin] : [...new Set(pairingConnectOrder(routes).map(addressOf))];
  if (addresses.length === 0 || addresses.length > MAX_ADDRESSES) return null;
  if (addresses.some((address) => address.length > MAX_ADDRESS_LENGTH)) return null;
  return {
    label: readLine(payload.label) || 'OpenChamber',
    fingerprint: readLine(payload.fingerprint),
    addresses,
    headerNames: Object.keys(headers.data ?? {}),
    link: linkOf({
      v: 2,
      pairingId: readText(payload.pairingId),
      secret: readText(payload.secret),
      label: readText(payload.label),
      serverId: readText(payload.serverId),
      fingerprint: readText(payload.fingerprint),
      expiresAt,
      candidates: routes,
      headers: headers.data,
    }),
  };
};

const routeDetail = (addresses) => (addresses.length === 1
  ? `This will add ${addresses[0]} as a remote instance and route this app's activity `
    + 'through it. Only continue if you trust this server and started the connection yourself.'
  : "This will add a remote instance and route this app's activity through one of these addresses, "
    + `tried in this order:\n\n${addresses.map((address, index) => `${index + 1}. ${address}`).join('\n')}\n\n`
    + 'Only continue if you trust all of them and started the connection yourself.');

export const connectDeepLinkPrompt = (locale, pairing) => {
  const label = pairing.fingerprint ? `${pairing.label} (${pairing.fingerprint})` : pairing.label;
  if (pairing.headerNames.length === 0) {
    return {
      title: 'Connect to OpenChamber server?',
      message: `Connect to "${label}"?`,
      detail: routeDetail(pairing.addresses),
      buttons: ['Connect', 'Cancel'],
    };
  }
  const messages = Object.hasOwn(connectLinkHeadersI18n, locale) ? connectLinkHeadersI18n[locale] : connectLinkHeadersI18n.en;
  return {
    title: messages['connectLink.headers.confirmTitle'],
    message: messages['connectLink.headers.confirmTitle'],
    detail: messages['connectLink.headers.confirmMessage']
      .replace('{origin}', () => pairing.addresses[0])
      .replace('{headers}', () => maskedPairingHeaderLines(pairing.headerNames)),
    buttons: [messages['connectLink.headers.confirmAction'], messages['connectLink.headers.cancel']],
  };
};
