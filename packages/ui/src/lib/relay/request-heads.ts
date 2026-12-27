import { TUNNEL_ACCEPT_ENCODING_HEADER, type TunnelHttpRequestPayload } from './protocol';
import type { normalizeTunnelRequest } from './tunnel-payloads';

export type TunnelRequest = Awaited<ReturnType<typeof normalizeTunnelRequest>>;

const MAX_HEADER_SETS = 256;

export const canDecompressGzip = typeof DecompressionStream === 'function';

export type RequestHeadEncoder = (request: TunnelRequest, extraHeaders: Record<string, string>) => TunnelHttpRequestPayload;

export const createRequestHeadEncoder = (compact: boolean): RequestHeadEncoder => {
  const headerSets = new Map<string, number>();
  return (request, extraHeaders) => {
    const { method, path, query } = request;
    const headers = canDecompressGzip ? { ...request.headers, [TUNNEL_ACCEPT_ENCODING_HEADER]: 'gzip' } : request.headers;
    const hasBody = request.body !== null;
    if (!compact) return { method, path, query, headers: { ...headers, ...extraHeaders }, hasBody };
    const head: TunnelHttpRequestPayload = { method, path, query };
    if (hasBody) head.hasBody = true;
    if (Object.keys(extraHeaders).length > 0) head.extraHeaders = extraHeaders;
    const signature = JSON.stringify(headers);
    const known = headerSets.get(signature);
    if (known !== undefined) return { ...head, headerSet: known };
    if (headerSets.size >= MAX_HEADER_SETS) return { ...head, headers };
    const headerSet = headerSets.size;
    headerSets.set(signature, headerSet);
    return { ...head, headers, headerSet };
  };
};
