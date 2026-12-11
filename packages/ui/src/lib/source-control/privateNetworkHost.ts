const PRIVATE_NAME_SUFFIXES = ['.local', '.lan', '.internal'];

export const isPrivateNetworkHost = (hostname: string): boolean => {
  const value = hostname.toLowerCase().replace(/\.$/, '');
  if (!value) return false;
  const ipv4 = value.split('.');
  if (ipv4.length === 4 && ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) {
    const [a, b] = ipv4.map(Number);
    return a === 10 || (a === 172 && b !== undefined && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
  }
  if (value.startsWith('[')) return /^\[(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(value);
  if (/^[\d.]+$/.test(value)) return false;
  return !value.includes('.') || PRIVATE_NAME_SUFFIXES.some((suffix) => value.endsWith(suffix) && value.length > suffix.length);
};

export const httpOriginOf = (url: string): string | null => {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' ? parsed.origin : null;
  } catch {
    return null;
  }
};

export const isConfirmedHttpInstanceOrigin = (instance: string, origin: string | undefined): boolean => {
  if (!origin) return false;
  try {
    const parsed = new URL(instance);
    return parsed.protocol === 'http:' && isPrivateNetworkHost(parsed.hostname) && parsed.origin === origin;
  } catch {
    return false;
  }
};
