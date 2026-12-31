import { binding } from '../../native.js';
import { normalizeDiscoveryEndpoint } from './discovery-endpoint.js';
import { isGitString } from './input-guards.js';
import type { SubmoduleManifest } from '../../../contracts/lib/git/submodule-discovery.js';
export type { SubmoduleEntry, SubmoduleManifest } from '../../../contracts/lib/git/submodule-discovery.js';

type API = typeof import('../../../contracts/lib/git/submodule-discovery.js');
export const SUBMODULE_DISCOVERY_LIMITS: API['SUBMODULE_DISCOVERY_LIMITS'] = Object.freeze({
  maxManifestBytes: 262144, maxGitlinkBytes: 262144, maxModules: 256,
  maxPathDepth: 16, maxRecursionDepth: 8, maxPublicRecords: 256,
});
const exceeded = 'SUBMODULE_DISCOVERY_LIMIT_EXCEEDED';
const invalid = (message: string, code = 'INVALID_SUBMODULE_MANIFEST') => Object.assign(new Error(message), { code });
function decode(input: string | Buffer, limit: number, label: string) {
  if (!Buffer.isBuffer(input) && !isGitString(input)) throw invalid(`${label} is invalid`);
  const data = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (data.length > limit) throw invalid(`${label} exceeds its byte limit`, exceeded);
  const text = data.toString('utf8');
  if (text.includes('\ufffd')) throw invalid(`${label} is not valid UTF-8`);
  return text;
}
function endpoint(url: string, submodulePath: string) {
  const unsafe = () => Object.assign(invalid('Submodule URL is unsafe'), { submodulePath });
  if (url.startsWith('./') || url.startsWith('../')) {
    if (/[\\?#]|[^\x20-\x7e\u0080-\uffff]/.test(url)) throw unsafe();
    return url;
  }
  try { return normalizeDiscoveryEndpoint(url, { trailingSlash: true }).endpoint; }
  catch { throw unsafe(); }
}
const parse = binding<(input: Parameters<API['parseSubmoduleManifest']>[0], limits: Record<string, number>,
  read: typeof decode, normalize: typeof endpoint) => Readonly<SubmoduleManifest>>('git.modules');
export const parseSubmoduleManifest: API['parseSubmoduleManifest'] = ({ gitmodulesConfig, gitlinks, recursionDepth = 0 }, overrides = {}) =>
  parse({ gitmodulesConfig, gitlinks, recursionDepth }, { ...SUBMODULE_DISCOVERY_LIMITS, ...overrides }, decode, endpoint);
const link = binding<(record: string) => boolean>('git.treeLink');
export const createGitlinksStream: API['createGitlinksStream'] = () => {
  const { maxGitlinkBytes } = SUBMODULE_DISCOVERY_LIMITS;
  const failure = (message: string, code = 'INVALID_REQUEST') => Object.assign(invalid(message, code), { status: 409 });
  let tail: Buffer = Buffer.alloc(0);
  let size = 0;
  let text = '';
  return Object.freeze({
    write(chunk: Buffer) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      tail = tail.length ? Buffer.concat([tail, bytes]) : bytes;
      for (let end = tail.indexOf(0); end !== -1; end = tail.indexOf(0)) {
        const row = tail.toString('utf8', 0, end);
        tail = tail.subarray(end + 1);
        if (row.includes('\ufffd')) throw failure('Tree listing is not valid UTF-8');
        if (!link(row)) continue;
        if (size + end + 1 > maxGitlinkBytes) throw failure('Submodule gitlink listing exceeds its byte limit', exceeded);
        size += end + 1;
        text += `${row}\0`;
      }
      if (tail.length > maxGitlinkBytes) throw failure('Tree listing record exceeds its byte limit', exceeded);
    },
    complete() {
      if (tail.length) throw failure('Tree listing is incomplete');
      return text;
    },
  });
};
