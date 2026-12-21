type PairingTransport = 'local' | 'lan' | 'relay';

export interface PairingTransportOptions {
  localUrl: string | null;
  lanUrl: string | null;
  relayAvailable: boolean;
}

export function pairingTransportFor(
  options: Pick<PairingTransportOptions, 'localUrl' | 'lanUrl'>,
  transport: PairingTransport,
  fallback: boolean,
  hubUrl: string | null,
) {
  if (hubUrl) return { serverUrl: hubUrl, includeRelay: false, includeDirect: true };
  if (transport === 'local') return { serverUrl: options.localUrl ?? undefined, includeRelay: false, includeDirect: true };
  if (transport === 'lan') return { serverUrl: options.lanUrl ?? undefined, includeRelay: fallback, includeDirect: true };
  if (fallback && options.lanUrl) return { serverUrl: options.lanUrl, includeRelay: true, includeDirect: true };
  return { includeRelay: true, includeDirect: false };
}

export function hubPairingUrl(options: Pick<PairingTransportOptions, 'lanUrl'>, origin: string): string | null {
  for (const candidate of [options.lanUrl, origin]) {
    if (!candidate) continue;
    try {
      const { protocol, hostname, origin: candidateOrigin } = new URL(candidate);
      if (protocol !== 'https:' && protocol !== 'http:') continue;
      if (hostname === '[::1]' || hostname === '0.0.0.0' || hostname.startsWith('127.')) continue;
      if (hostname === 'localhost' || hostname.endsWith('.localhost')) continue;
      return candidateOrigin;
    } catch {
      continue;
    }
  }
  return null;
}
