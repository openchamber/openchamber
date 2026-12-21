import { isPrivateNetworkHost } from './source-control/privateNetworkHost';

const LOOPBACK_V4 = /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const isPlainHttpGitHost = (hostname: string): boolean => {
  const value = hostname.toLowerCase();
  return value === 'localhost' || value === '[::1]' || LOOPBACK_V4.test(value) || isPrivateNetworkHost(value);
};

export const isSafeDisplayEndpoint = (value: string): boolean => {
  if (!value.includes('://')) {
    const match = value.match(/^(?:[A-Za-z0-9._-]+@)?[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?:([^\s:\\]+)$/);
    return Boolean(match && !/[?#]/.test(value) && !match[1].startsWith('-')
      && match[1].split('/').every((part) => part && part !== '.' && part !== '..'));
  }
  try {
    const url = new URL(value);
    const pathname = decodeURIComponent(url.pathname);
    return (url.protocol === 'https:' || url.protocol === 'ssh:' || (url.protocol === 'http:' && isPlainHttpGitHost(url.hostname)))
      && !url.username && !url.password && !url.search && !url.hash
      && Boolean(url.hostname && url.pathname && url.pathname !== '/')
      && /^[\x20-\x5b\x5d-\x7e\u0080-\uffff]*$/.test(pathname)
      && pathname.split('/').slice(1).every((part) => part && part !== '.' && part !== '..');
  } catch {
    return false;
  }
};
