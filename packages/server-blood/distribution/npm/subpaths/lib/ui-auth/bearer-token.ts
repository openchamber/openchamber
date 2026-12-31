type Request = { headers?: { authorization?: string | string[] } };

export function getBearerTokenFromRequest(request?: Request | null) {
  const raw = request?.headers?.authorization;
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== 'string') return null;
  return /^bearer\s+(.+)$/i.exec(header)?.[1]?.trim() || null;
}
