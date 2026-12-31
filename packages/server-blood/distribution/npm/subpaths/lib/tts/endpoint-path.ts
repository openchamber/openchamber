import { isString } from '../shared/object-guards.js';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/tts/endpoint-path.js';

const decode = (part: string) => {
  try { return decodeURIComponent(part); } catch { return ''; }
};
const normalize = binding<(path: string, length: number, spaces: RegExp, scheme: RegExp, decoder: typeof decode) => ReturnType<typeof API.normalizeEndpointPath>>('speech.endpoint');
export const normalizeEndpointPath: typeof API.normalizeEndpointPath = input => {
  const text = isString(input) ? input.trim() : '';
  return normalize(text, text.length, /\s/, /^[a-zA-Z][a-zA-Z\d+.-]*:/, decode);
};

export const createEndpointPathFetch: typeof API.createEndpointPathFetch = ({ endpointPath, defaultPath, baseFetch = globalThis.fetch }) => async (input, init) => {
  const url = isString(input) || input instanceof URL ? URL.parse(String(input)) : null;
  if (!url?.pathname.endsWith(defaultPath)) return baseFetch(input, init);
  url.pathname = url.pathname.slice(0, -defaultPath.length) + endpointPath;
  return baseFetch(url.href, init);
};
