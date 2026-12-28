import { isString } from '../shared/guards.js';
import { normalizeDiscoveryEndpoint, resolveGitRelativeEndpoint } from './discovery-endpoint.js';

export type LfsQuery = (args: string[], input: Buffer) => Promise<Buffer>;
export interface LfsPointer {
  oid: string;
  size: number;
}
export interface LfsPointerSample {
  path: string;
  content: string | Buffer;
}
export interface LfsObjectEntry {
  oid: string;
  type: string;
}
export interface LfsLimits {
  maxFilesBytes: number;
  maxBatchBytes: number;
  fileBatchSize: number;
  maxAttributesBytes: number;
  maxConfigBytes: number;
  maxAttributeRecords: number;
  maxPointerSamples: number;
  maxPointerBytes: number;
  maxPublicRecords: number;
  maxRemoteUrls: number;
}
export interface LfsPushConfigInput {
  lfsConfigOutput: string | Buffer;
  effectiveConfigOutput: string | Buffer;
  gitRemoteName: string;
  gitRemoteUrl: string;
}
export interface LfsDiscoveryInput {
  attributesOutput: string | Buffer;
  pointerSamples: LfsPointerSample[];
  lfsConfigOutput?: string | Buffer;
  effectiveConfigOutput?: string | Buffer;
  gitRemoteName: string;
  gitRemoteUrl: string;
  remoteLfsUrls?: { remote: string; url: string }[];
  lfsBinaryAvailable: boolean;
  pointerScanComplete?: boolean;
}
type BlobCandidate = LfsPointer & { path?: string };
type LfsCandidate = ReturnType<typeof resolveGitRelativeEndpoint>;
export type LfsEndpoint =
  | Readonly<{ status: 'resolved'; source: string; candidate: LfsCandidate }>
  | Readonly<{ status: 'unresolved'; reason: 'ssh-git-remote' }>;
export type LfsClient =
  | Readonly<{ status: 'not-required' | 'available' }>
  | Readonly<{ status: 'missing'; code: 'GIT_LFS_CLIENT_MISSING'; action: 'install-git-lfs' }>;

export const LFS_CLIENT_MISSING_ERROR = Object.freeze({
  code: 'GIT_LFS_CLIENT_MISSING',
  message: 'Install Git LFS on the server if needed, then run git lfs install and retry.',
});

export const LFS_DISCOVERY_LIMITS = Object.freeze({
  maxFilesBytes: 16 * 1024 * 1024,
  maxBatchBytes: 256 * 1024,
  fileBatchSize: 1_024,
  maxAttributesBytes: 256 * 1024,
  maxConfigBytes: 256 * 1024,
  maxAttributeRecords: 1_024,
  maxPointerSamples: 256,
  maxPointerBytes: 1_024,
  maxPublicRecords: 256,
  maxRemoteUrls: 256,
});

export const LFS_CHECKOUT_LIMITS = Object.freeze({
  ...LFS_DISCOVERY_LIMITS,
  maxBatchBytes: 2 * 1024 * 1024,
  fileBatchSize: 8_192,
  maxAttributesBytes: 2 * 1024 * 1024,
  maxAttributeRecords: 8_192,
});

const CONTROL_PATTERN = /[^\x20-\x7e\u0080-\uffff]/;
const OID_PATTERN = /^sha256:([0-9a-f]{64})$/;
const SIZE_PATTERN = /^(0|[1-9][0-9]*)$/;
export const SAFE_FILTERS = Object.freeze({
  'filter.lfs.clean': 'git-lfs clean -- %f',
  'filter.lfs.smudge': 'git-lfs smudge -- %f',
  'filter.lfs.process': 'git-lfs filter-process',
});

const isSafeFilterName = (key: string): key is keyof typeof SAFE_FILTERS => Object.hasOwn(SAFE_FILTERS, key);

const lfsError = (message: string, code = 'INVALID_LFS_DISCOVERY_INPUT') => Object.assign(new Error(message), { code });

const boundedText = (value: string | Buffer, maxBytes: number, label: string) => {
  if (!(isString(value) || Buffer.isBuffer(value))) throw lfsError(`${label} is invalid`);
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
  if (bytes.byteLength > maxBytes) throw lfsError(`${label} exceeds its byte limit`, 'LFS_DISCOVERY_LIMIT_EXCEEDED');
  const text = bytes.toString('utf8');
  if (text.includes('\ufffd')) throw lfsError(`${label} is not valid UTF-8`);
  return text;
};

const parseConfig = (value: string | Buffer, limits: LfsLimits, label: string, { allowRepeatedCanonicalFilters = false } = {}) => {
  const text = boundedText(value, limits.maxConfigBytes, label);
  if (!text) return new Map<string, string>();
  if (!text.endsWith('\0')) throw lfsError(`${label} is incomplete`);
  const result = new Map<string, string>();
  for (const record of text.slice(0, -1).split('\0')) {
    const separator = record.indexOf('\n');
    if (separator <= 0 || separator === record.length - 1) throw lfsError(`${label} record is malformed`);
    const key = record.slice(0, separator).toLowerCase();
    const configValue = record.slice(separator + 1);
    const repeatedCanonicalFilter = allowRepeatedCanonicalFilters && result.get(key) === configValue
      && ((isSafeFilterName(key) && SAFE_FILTERS[key] === configValue) || (key === 'filter.lfs.required' && configValue === 'true'));
    if (result.has(key) && !repeatedCanonicalFilter) throw lfsError(`${label} contains duplicate ${key}`);
    result.set(key, configValue);
  }
  return result;
};

const validateRepositoryPath = (value: string | undefined) => {
  if (!value || value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)
    || value.includes('\\') || CONTROL_PATTERN.test(value)
    || value.split('/').some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')) {
    throw lfsError('LFS discovery path is unsafe');
  }
  return value;
};

const parseAttributes = (value: string | Buffer, limits: LfsLimits) => {
  const text = boundedText(value, limits.maxAttributesBytes, 'Effective attributes output');
  if (!text) return [];
  if (!text.endsWith('\0')) throw lfsError('Effective attributes output is incomplete');
  const fields = text.slice(0, -1).split('\0');
  if (fields.length % 3 !== 0 || fields.length / 3 > limits.maxAttributeRecords) {
    throw lfsError('Effective attributes output is malformed', fields.length / 3 > limits.maxAttributeRecords
      ? 'LFS_DISCOVERY_LIMIT_EXCEEDED' : 'INVALID_LFS_DISCOVERY_INPUT');
  }
  const paths = [];
  const seen = new Set();
  for (let index = 0; index < fields.length; index += 3) {
    const filePath = validateRepositoryPath(fields[index]);
    if (fields[index + 1] !== 'filter') throw lfsError('Effective attributes output is malformed');
    if (fields[index + 2] === 'lfs' && !seen.has(filePath)) {
      seen.add(filePath);
      paths.push(filePath);
    }
  }
  return paths;
};

const readSmallBlobs = async <Candidate extends BlobCandidate>(query: LfsQuery, candidates: Candidate[], limits: LfsLimits, label: string) => {
  const read = [];
  for (let start = 0; start < candidates.length;) {
    const chunk = [];
    let bytes = 0;
    while (start < candidates.length) {
      const candidate = candidates[start];
      if (candidate === undefined) throw lfsError(`${label} batch is incomplete`);
      const entryBytes = Buffer.byteLength(`${candidate.oid} blob ${candidate.size}\n`) + candidate.size + 1;
      if (chunk.length && bytes + entryBytes > limits.maxBatchBytes) break;
      chunk.push(candidate);
      bytes += entryBytes;
      start += 1;
    }
    const contents = await query(['cat-file', '--batch'], Buffer.from(`${chunk.map((file) => file.oid).join('\n')}\n`));
    if (!Buffer.isBuffer(contents) || contents.length > limits.maxBatchBytes) throw lfsError(`${label} batch is invalid`);
    let position = 0;
    for (const candidate of chunk) {
      const header = Buffer.from(`${candidate.oid} blob ${candidate.size}\n`);
      if (!contents.subarray(position, position + header.length).equals(header)) throw lfsError(`${label} batch header is invalid`);
      position += header.length;
      const content = contents.subarray(position, position + candidate.size);
      position += candidate.size;
      if (content.length !== candidate.size || contents[position++] !== 10) throw lfsError(`${label} batch is incomplete`);
      read.push({ candidate, content });
    }
    if (position !== contents.length) throw lfsError(`${label} batch contains unexpected output`);
  }
  return read;
};

export function createLfsFileScanner(query: LfsQuery, gitlinkPaths: string[] = []) {
  const limits = LFS_CHECKOUT_LIMITS;
  const gitlinks = new Set(gitlinkPaths);
  const attributes: string[] = [];
  let attributesBytes = 0;
  const pointerSamples: LfsPointerSample[] = [];
  const prefix = Buffer.from('version https://git-lfs.github.com/spec/');

  const scanBatch = async (files: string[], objects?: Map<string, LfsObjectEntry>): Promise<void> => {
    if (!Array.isArray(files) || !files.length) return;
    const batch: string[] = [];
    let batchBytes = 0;
    for (const value of files) {
      const file = validateRepositoryPath(value);
      const bytes = Buffer.byteLength(file) + 32;
      if (bytes > LFS_DISCOVERY_LIMITS.maxBatchBytes) throw lfsError('Tracked path exceeds its byte limit', 'LFS_DISCOVERY_LIMIT_EXCEEDED');
      if (batch.length >= limits.fileBatchSize || batchBytes + bytes > limits.maxBatchBytes) {
        await scanBatch(batch, objects);
        batch.length = 0;
        batchBytes = 0;
      }
      if (!gitlinks.has(file)) {
        batch.push(file);
        batchBytes += bytes;
      }
    }
    if (!batch.length) return;
    const entries = batch.map((file) => {
      const entry = objects?.get(file);
      if (!entry) throw lfsError('Tracked file has no object id');
      return entry;
    });
    let output: Buffer;
    try {
      output = await query(['check-attr', '--stdin', '-z', 'filter'], Buffer.from(`${batch.join('\0')}\0`));
    } catch (error) {
      if (batch.length < 2 || !(error instanceof Error) || !('code' in error) || error.code !== 'LFS_DISCOVERY_LIMIT_EXCEEDED') throw error;
      const middle = Math.floor(batch.length / 2);
      await scanBatch(batch.slice(0, middle), objects);
      return scanBatch(batch.slice(middle), objects);
    }
    const selected = parseAttributes(output, limits);
    const fields = output.toString('utf8').split('\0');
    if (fields.length !== batch.length * 3 + 1 || batch.some((file, index) => fields[index * 3] !== file)) {
      throw lfsError('Effective attributes output does not cover the requested files');
    }
    for (const file of selected) {
      const record = `${file}\0filter\0lfs\0`;
      const recordBytes = Buffer.byteLength(record);
      if (attributes.length >= limits.maxPublicRecords || attributesBytes + recordBytes > LFS_DISCOVERY_LIMITS.maxAttributesBytes) break;
      attributesBytes += recordBytes;
      attributes.push(record);
    }

    const metadata = boundedText(await query(['cat-file', '--batch-check'],
      Buffer.from(`${entries.map((entry) => entry.oid).join('\n')}\n`)), limits.maxBatchBytes, 'Git object metadata');
    const records = metadata.split('\n');
    if (records.pop() !== '' || records.length !== batch.length) throw lfsError('Git object metadata is incomplete');
    const candidates = [];
    for (let index = 0; index < records.length; index += 1) {
      const match = records[index]?.match(/^([0-9a-f]{40}(?:[0-9a-f]{24})?) (blob|commit) (0|[1-9][0-9]*)$/);
      const entry = entries[index];
      if (!match || !entry || match[1] !== entry.oid || match[2] !== entry.type
        || !Number.isSafeInteger(Number(match[3]))) {
        throw lfsError('Git object metadata is invalid');
      }
      if (match[2] === 'blob' && Number(match[3]) <= limits.maxPointerBytes) {
        const filePath = batch[index];
        if (filePath === undefined) throw lfsError('Git object metadata is invalid');
        candidates.push({ path: filePath, oid: entry.oid, size: Number(match[3]) });
      }
    }
    const selectedPaths = new Set(selected);
    candidates.sort((left, right) => Number(selectedPaths.has(right.path)) - Number(selectedPaths.has(left.path)));
    if (!candidates.length) return;
    for (const { candidate, content } of await readSmallBlobs(query, candidates, limits, 'Git object')) {
      if (content.subarray(0, prefix.length).equals(prefix)) {
        parseLfsPointer(content);
        if (pointerSamples.length < limits.maxPointerSamples) {
          pointerSamples.push({ path: candidate.path, content: Buffer.from(content) });
        }
      }
    }
  };

  return Object.freeze({
    scanBatch,
    result: () => ({ attributesOutput: attributes.join(''), pointerSamples, pointerScanComplete: true }),
  });
}

export function parseLfsPointer(content: string | Buffer, { maxBytes = LFS_DISCOVERY_LIMITS.maxPointerBytes }: { maxBytes?: number } = {}): Readonly<LfsPointer> | null {
  const text = boundedText(content, maxBytes, 'LFS pointer sample');
  if (text.startsWith('version https://git-lfs.github.com/spec/v1') && text.includes('\r')) {
    throw lfsError('LFS pointer is malformed');
  }
  const normalized = text.endsWith('\n') ? text.slice(0, -1) : text;
  const lines = normalized.split('\n');
  if (lines[0] !== 'version https://git-lfs.github.com/spec/v1') {
    if (lines[0]?.startsWith('version https://git-lfs.github.com/spec/')) {
      throw lfsError('LFS pointer is malformed');
    }
    return null;
  }
  if (lines.length < 3 || lines.some((line) => line.endsWith('\r'))) throw lfsError('LFS pointer is malformed');
  const oidLines = lines.filter((line) => line.startsWith('oid '));
  const sizeLines = lines.filter((line) => line.startsWith('size '));
  const extensionLines = lines.slice(1, -2);
  const oidLine = oidLines[0];
  const sizeLine = sizeLines[0];
  if (oidLines.length !== 1 || sizeLines.length !== 1 || oidLine === undefined || sizeLine === undefined
    || lines.at(-2) !== oidLines[0] || lines.at(-1) !== sizeLines[0]
    || extensionLines.some((line) => !/^ext-[A-Za-z0-9][A-Za-z0-9.-]* [A-Za-z0-9+/=._:-]+$/.test(line))) {
    throw lfsError('LFS pointer is malformed');
  }
  const oid = oidLine.slice(4).match(OID_PATTERN);
  const size = sizeLine.slice(5);
  if (!oid || !SIZE_PATTERN.test(size)) throw lfsError('LFS pointer is malformed');
  const numericSize = Number(size);
  if (!Number.isSafeInteger(numericSize)) throw lfsError('LFS pointer size is outside the supported range');
  return Object.freeze({ oid: oid[1] ?? '', size: numericSize });
}

export async function scanLfsPushObjects(objectIdsOutput: string | Buffer, query: LfsQuery) {
  const limits = LFS_DISCOVERY_LIMITS;
  const text = boundedText(objectIdsOutput, limits.maxFilesBytes, 'Push object listing');
  if (text && !text.endsWith('\n')) throw lfsError('Push object listing is incomplete');
  const pointers = new Map<string, Readonly<LfsPointer>>();
  const prefix = Buffer.from('version https://git-lfs.github.com/spec/');
  for (let offset = 0; offset < text.length;) {
    const batch = [];
    while (offset < text.length && batch.length < limits.fileBatchSize) {
      const end = text.indexOf('\n', offset);
      const oid = text.slice(offset, end);
      if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(oid)) throw lfsError('Push object ID is invalid');
      batch.push(oid);
      offset = end + 1;
    }
    const metadata = boundedText(await query(['cat-file', '--batch-check'], Buffer.from(`${batch.join('\n')}\n`)),
      limits.maxBatchBytes, 'Push object metadata').split('\n');
    if (metadata.pop() !== '' || metadata.length !== batch.length) throw lfsError('Push object metadata is incomplete');
    const candidates = [];
    for (let index = 0; index < batch.length; index += 1) {
      const match = metadata[index]?.match(/^([0-9a-f]{40}(?:[0-9a-f]{24})?) (blob|tree|commit|tag) (0|[1-9][0-9]*)$/);
      if (!match || match[1] !== batch[index] || !Number.isSafeInteger(Number(match[3]))) throw lfsError('Push object metadata is invalid');
      if (match[2] === 'blob' && Number(match[3]) <= limits.maxPointerBytes) {
        candidates.push({ oid: match[1] ?? '', size: Number(match[3]) });
      }
    }
    if (!candidates.length) continue;
    for (const { content } of await readSmallBlobs(query, candidates, limits, 'Push object')) {
      if (!content.subarray(0, prefix.length).equals(prefix)) continue;
      const pointer = parseLfsPointer(content);
      if (!pointer) throw lfsError('LFS pointer is malformed');
      if (pointers.has(pointer.oid) && pointers.get(pointer.oid)?.size !== pointer.size) throw lfsError('LFS pointer sizes disagree');
      pointers.set(pointer.oid, pointer);
      if (pointers.size > limits.maxPublicRecords) throw lfsError('Push LFS object limit exceeded', 'LFS_DISCOVERY_LIMIT_EXCEEDED');
    }
  }
  return [...pointers.values()];
}

const validateExecutableConfig = (config: Map<string, string>) => {
  for (const [key, value] of config) {
    if (key.startsWith('lfs.customtransfer.') || key === 'lfs.standalonetransferagent') {
      throw lfsError('Custom LFS transfer configuration is unsafe', 'UNSAFE_LFS_EXECUTABLE_CONFIG');
    }
    if (key in SAFE_FILTERS && (!isSafeFilterName(key) || value !== SAFE_FILTERS[key])) {
      throw lfsError('Custom LFS filter configuration is unsafe', 'UNSAFE_LFS_EXECUTABLE_CONFIG');
    }
  }
};

const httpsCandidate = (value: string, gitRemoteUrl: string) => {
  let candidate;
  try {
    candidate = resolveGitRelativeEndpoint(value, gitRemoteUrl);
  } catch {
    throw lfsError('LFS endpoint is malformed');
  }
  if (candidate.kind !== 'https') throw lfsError('LFS endpoint must use HTTPS');
  return candidate;
};

const httpsRemoteLfsEndpoint = (repositoryUrl: string) => {
  const base = repositoryUrl.replace(/\/$/, '');
  return `${base}${base.endsWith('.git') ? '' : '.git'}/info/lfs`;
};

const sshRemoteHttpsEndpoint = (gitRemote: ReturnType<typeof normalizeDiscoveryEndpoint>) => {
  const decodedPath = gitRemote.path.startsWith('/') ? gitRemote.path : `/${gitRemote.path}`;
  const repositoryPath = decodedPath.split('/').map((part) => part ? encodeURIComponent(part) : part).join('/');
  return `https://${gitRemote.host}${repositoryPath}${repositoryPath.endsWith('.git') ? '' : '.git'}/info/lfs`;
};

export function resolveLfsPushConfig({ lfsConfigOutput, effectiveConfigOutput, gitRemoteName, gitRemoteUrl }: LfsPushConfigInput) {
  const committed = parseConfig(lfsConfigOutput, LFS_DISCOVERY_LIMITS, 'Committed LFS configuration');
  const effective = parseConfig(effectiveConfigOutput, LFS_DISCOVERY_LIMITS, 'Effective LFS configuration', { allowRepeatedCanonicalFilters: true });
  validateExecutableConfig(effective);
  const remoteUrlKey = `remote.${gitRemoteName.toLowerCase()}.lfsurl`;
  for (const key of committed.keys()) {
    if (!['lfs.url', 'lfs.pushurl', 'lfs.allowincompletepush', remoteUrlKey].includes(key)) {
      throw lfsError('Unsupported committed LFS publication configuration');
    }
  }
  const value = (key: string) => effective.get(key) ?? committed.get(key);
  const configured = value('lfs.pushurl') || value('lfs.url')
    || effective.get(`remote.${gitRemoteName.toLowerCase()}.lfspushurl`) || value(remoteUrlKey);
  const remote = normalizeDiscoveryEndpoint(gitRemoteUrl, { ownRemote: true });
  const endpoint = configured ? httpsCandidate(configured, gitRemoteUrl)
    : remote.kind === 'https' ? httpsCandidate(httpsRemoteLfsEndpoint(remote.endpoint), gitRemoteUrl) : null;
  const storagePath = effective.get('lfs.storage') ?? null;
  if (storagePath !== null && (!storagePath || CONTROL_PATTERN.test(storagePath))) throw lfsError('LFS storage path is invalid');
  return { endpoint, storagePath };
}

export function discoverLfs({
  attributesOutput,
  pointerSamples,
  lfsConfigOutput = '',
  effectiveConfigOutput = '',
  gitRemoteName,
  gitRemoteUrl,
  remoteLfsUrls = [],
  lfsBinaryAvailable,
  pointerScanComplete = true,
}: LfsDiscoveryInput, limitOverrides: Partial<LfsLimits> = {}) {
  const limits = { ...LFS_DISCOVERY_LIMITS, ...limitOverrides };
  if (!isString(gitRemoteName) || !gitRemoteName || CONTROL_PATTERN.test(gitRemoteName)
    || !isString(gitRemoteUrl) || (lfsBinaryAvailable !== true && lfsBinaryAvailable !== false)
    || (pointerScanComplete !== true && pointerScanComplete !== false)
    || !Array.isArray(pointerSamples) || !Array.isArray(remoteLfsUrls)) {
    throw lfsError('LFS discovery input is invalid');
  }
  const gitRemote = normalizeDiscoveryEndpoint(gitRemoteUrl, { ownRemote: true });
  const attributePaths = parseAttributes(attributesOutput, limits);
  if (pointerSamples.length > limits.maxPointerSamples || remoteLfsUrls.length > limits.maxRemoteUrls) {
    throw lfsError('LFS discovery input exceeds its record limit', 'LFS_DISCOVERY_LIMIT_EXCEEDED');
  }
  const pointers = [];
  const seenPointerPaths = new Set();
  for (const sample of pointerSamples) {
    if (!sample || Object.getPrototypeOf(sample) !== Object.prototype
      || Object.keys(sample).length !== 2 || !Object.hasOwn(sample, 'path') || !Object.hasOwn(sample, 'content')) {
      throw lfsError('LFS pointer sample is invalid');
    }
    const samplePath = validateRepositoryPath(sample.path);
    if (seenPointerPaths.has(samplePath)) throw lfsError(`LFS pointer sample ${samplePath} is duplicated`);
    seenPointerPaths.add(samplePath);
    const pointer = parseLfsPointer(sample.content, { maxBytes: limits.maxPointerBytes });
    if (pointer) {
      pointers.push(Object.freeze({ path: samplePath, ...pointer }));
      if (pointers.length > limits.maxPublicRecords) {
        throw lfsError('LFS pointers exceed their public record limit', 'LFS_DISCOVERY_LIMIT_EXCEEDED');
      }
    }
  }

  const lfsConfig = parseConfig(lfsConfigOutput, limits, '.lfsconfig output');
  const effectiveConfig = parseConfig(effectiveConfigOutput, limits, 'Effective LFS config output', { allowRepeatedCanonicalFilters: true });
  validateExecutableConfig(effectiveConfig);
  for (const key of lfsConfig.keys()) {
    if (key !== 'lfs.url' && key !== `remote.${gitRemoteName.toLowerCase()}.lfsurl`) {
      throw lfsError(`Unsupported .lfsconfig key ${key}`);
    }
  }
  const remoteUrls = new Map<string, string>();
  for (const record of remoteLfsUrls) {
    if (!record || Object.getPrototypeOf(record) !== Object.prototype
      || Object.keys(record).length !== 2 || !isString(record.remote) || !isString(record.url)
      || !record.remote || CONTROL_PATTERN.test(record.remote) || remoteUrls.has(record.remote)) {
      throw lfsError('Remote-specific LFS URL input is invalid');
    }
    remoteUrls.set(record.remote, record.url);
    httpsCandidate(record.url, gitRemoteUrl);
  }

  const needed = attributePaths.length > 0 || pointers.length > 0 || lfsConfig.size > 0;

  const remoteUrlKey = `remote.${gitRemoteName.toLowerCase()}.lfsurl`;
  const configuredEndpoints: [string, string | undefined, string][] = [
    ['lfs.url', effectiveConfig.get('lfs.url'), 'git-config'],
    ['lfs.url', lfsConfig.get('lfs.url'), 'lfsconfig'],
    [remoteUrlKey, remoteUrls.get(gitRemoteName) || effectiveConfig.get(remoteUrlKey), 'remote'],
    [remoteUrlKey, lfsConfig.get(remoteUrlKey), 'remote'],
  ];
  const configured = configuredEndpoints.find(([, url]) => url);
  let endpoint: LfsEndpoint;
  if (configured) {
    endpoint = Object.freeze({
      status: 'resolved',
      source: configured[2],
      candidate: httpsCandidate(configured[1] ?? '', gitRemoteUrl),
    });
  } else if (gitRemote.kind === 'https') {
    endpoint = Object.freeze({
      status: 'resolved',
      source: 'git-remote',
      candidate: httpsCandidate(httpsRemoteLfsEndpoint(gitRemote.endpoint), gitRemoteUrl),
    });
  } else if (needed) {
    endpoint = Object.freeze({
      status: 'resolved',
      source: 'git-remote',
      candidate: httpsCandidate(sshRemoteHttpsEndpoint(gitRemote), gitRemoteUrl),
    });
  } else {
    endpoint = Object.freeze({ status: 'unresolved', reason: 'ssh-git-remote' });
  }
  if (!needed && !pointerScanComplete) {
    throw lfsError('LFS pointer scan did not cover every tracked file', 'LFS_DISCOVERY_LIMIT_EXCEEDED');
  }
  let client: LfsClient;
  if (!needed) {
    client = Object.freeze({ status: 'not-required' });
  } else if (lfsBinaryAvailable && (effectiveConfig.has('filter.lfs.clean') || (!pointers.length && pointerScanComplete))) {
    client = Object.freeze({ status: 'available' });
  } else {
    client = Object.freeze({
      status: 'missing',
      code: 'GIT_LFS_CLIENT_MISSING',
      action: 'install-git-lfs',
    });
  }
  const extensionConfigured = [...effectiveConfig.keys()].some((key) => key.startsWith('lfs.extension.'));
  return Object.freeze({
    needed,
    attributePaths: Object.freeze(attributePaths),
    pointers: Object.freeze(pointers),
    endpoint,
    client,
    cleanFilter: effectiveConfig.get('filter.lfs.clean') === SAFE_FILTERS['filter.lfs.clean'] && !extensionConfigured
      ? SAFE_FILTERS['filter.lfs.clean'] : null,
  });
}
