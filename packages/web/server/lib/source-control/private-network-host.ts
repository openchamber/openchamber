const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const PRIVATE_NAME_SUFFIXES = ['.local', '.lan', '.internal'];

export const isLoopbackOriginHost = (hostname: string) => LOOPBACK_HOSTS.has(String(hostname).toLowerCase());

const privateIpv4 = (value: string) => {
  const parts = value.split('.');
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return null;
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b !== undefined && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
};

const privateIpv6 = (value: string) => /^\[(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(value);

export const isPrivateNetworkHost = (hostname: string) => {
  const value = String(hostname).toLowerCase().replace(/\.$/, '');
  if (!value) return false;
  const ipv4 = privateIpv4(value);
  if (ipv4 !== null) return ipv4;
  if (value.startsWith('[')) return privateIpv6(value);
  if (/^[\d.]+$/.test(value)) return false;
  return !value.includes('.') || PRIVATE_NAME_SUFFIXES.some((suffix) => value.endsWith(suffix) && value.length > suffix.length);
};
