import crypto from 'node:crypto';

export interface ParsedScryptUiPasswordHash {
  algorithm: 'scrypt';
  N: number;
  r: number;
  p: number;
  salt: Buffer;
  hash: Buffer;
}

export interface ParsedPbkdf2UiPasswordHash {
  algorithm: 'pbkdf2-sha256' | 'pbkdf2-sha512';
  iterations: number;
  salt: Buffer;
  hash: Buffer;
}

export type ParsedUiPasswordHash = ParsedScryptUiPasswordHash | ParsedPbkdf2UiPasswordHash;

export interface HashUiPasswordOptions {
  N?: number;
  r?: number;
  p?: number;
  salt?: Buffer;
  saltLength?: number;
  keyLength?: number;
}

interface ScryptParameters {
  N: number;
  r: number;
  p: number;
}

const DEFAULT_SCRYPT_N = 1 << 14;
const DEFAULT_SCRYPT_R = 8;
const DEFAULT_SCRYPT_P = 1;
const DEFAULT_SCRYPT_SALT_LENGTH = 16;
const DEFAULT_SCRYPT_KEY_LENGTH = 64;
const DEFAULT_PBKDF2_ITERATIONS = 600_000;
const MAX_SCRYPT_N = 1 << 20;
const MAX_SCRYPT_R = 32;
const MAX_SCRYPT_P = 16;
const MAX_SCRYPT_MEMORY_BYTES = 512 * 1024 * 1024;
const MAX_SALT_BYTES = 1024;
const MIN_HASH_BYTES = 8;
const MAX_HASH_BYTES = 1024;
const MAX_PBKDF2_ITERATIONS = 10_000_000;
const MIN_PBKDF2_ITERATIONS = 1_000;

const UI_PASSWORD_HASH_PATTERN = /^\$?(?:scrypt|pbkdf2-sha(?:256|512))[$:]/i;

export const normalizeUiPassword = (candidate: string | null | undefined): string => (
  candidate ? candidate.normalize().trim() : ''
);

export const isUiPasswordHash = (value: unknown): value is string => (
  typeof value === 'string' && UI_PASSWORD_HASH_PATTERN.test(value.trim())
);

const invalidHash = (reason: string): never => {
  throw new Error(`Invalid UI password hash: ${reason}`);
};

const parseInteger = (text: string, label: string): number => {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    return invalidHash(`${label} must be an integer`);
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed)) {
    return invalidHash(`${label} is out of range`);
  }
  return parsed;
};

const validateSaltAndHash = (salt: Buffer, hash: Buffer): void => {
  if (salt.length === 0 || salt.length > MAX_SALT_BYTES) {
    invalidHash('salt length is out of range');
  }
  if (hash.length < MIN_HASH_BYTES || hash.length > MAX_HASH_BYTES) {
    invalidHash('hash length is out of range');
  }
};

const resolveScryptN = (value: number) => (
  value > 2 && value <= 30 && (value & (value - 1)) !== 0 ? 2 ** value : value
);

const validateScryptParams = (N: number, r: number, p: number): void => {
  if (!Number.isInteger(N) || N < 2 || N > MAX_SCRYPT_N || (N & (N - 1)) !== 0) {
    invalidHash(`N must be a power of two between 2 and ${MAX_SCRYPT_N}`);
  }
  if (!Number.isInteger(r) || r < 1 || r > MAX_SCRYPT_R) {
    invalidHash(`r must be an integer between 1 and ${MAX_SCRYPT_R}`);
  }
  if (!Number.isInteger(p) || p < 1 || p > MAX_SCRYPT_P) {
    invalidHash(`p must be an integer between 1 and ${MAX_SCRYPT_P}`);
  }
  if (128 * N * r > MAX_SCRYPT_MEMORY_BYTES) {
    invalidHash('scrypt parameters require too much memory');
  }
};

const scryptMaxmem = (N: number, r: number) => Math.max(
  32 * 1024 * 1024,
  128 * N * r + 1024 * 1024,
);

const decodeHashField = (raw: string, label: string): Buffer => {
  const text = raw.trim();
  if (!text) {
    return invalidHash(`${label} is blank`);
  }
  if (/^[0-9a-fA-F]+$/.test(text) && text.length % 2 === 0 && text.length >= 16) {
    return Buffer.from(text, 'hex');
  }
  if (!/^[A-Za-z0-9+/._-]+={0,2}$/.test(text)) {
    return invalidHash(`${label} is not valid base64`);
  }
  const unpadded = text
    .replace(/=+$/, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/\./g, '+');
  if (!unpadded || unpadded.length % 4 === 1) {
    return invalidHash(`${label} is not valid base64`);
  }
  const padded = unpadded + '='.repeat((4 - (unpadded.length % 4)) % 4);
  const decoded = Buffer.from(padded, 'base64');
  if (!decoded.length || decoded.toString('base64').replace(/=+$/, '') !== unpadded) {
    return invalidHash(`${label} is not valid base64`);
  }
  return decoded;
};

const parseScryptParams = (raw: string): ScryptParameters => {
  let N = DEFAULT_SCRYPT_N;
  let r = DEFAULT_SCRYPT_R;
  let p = DEFAULT_SCRYPT_P;
  const text = raw.trim();
  if (!text) {
    return invalidHash('scrypt parameters are blank');
  }
  if (text.includes('=')) {
    const seen = new Set<string>();
    for (const segment of text.split(',')) {
      const equals = segment.indexOf('=');
      if (equals < 0) {
        return invalidHash('scrypt parameters must use key=value pairs');
      }
      const key = segment.slice(0, equals).trim().toLowerCase();
      if (!key || seen.has(key)) {
        return invalidHash('scrypt parameters contain a duplicate or blank key');
      }
      seen.add(key);
      const value = parseInteger(segment.slice(equals + 1), key);
      if (key === 'ln' || key === 'logn' || key === 'log2n') {
        if (value > 30) {
          return invalidHash('ln is out of range');
        }
        N = 2 ** value;
      } else if (key === 'n') {
        N = value;
      } else if (key === 'r') {
        r = value;
      } else if (key === 'p') {
        p = value;
      } else {
        return invalidHash(`unknown scrypt parameter "${key}"`);
      }
    }
  } else {
    const parts = text.split(',');
    if (parts.length === 3) {
      N = resolveScryptN(parseInteger(parts[0] ?? '', 'N'));
      r = parseInteger(parts[1] ?? '', 'r');
      p = parseInteger(parts[2] ?? '', 'p');
    } else if (parts.length === 1) {
      N = resolveScryptN(parseInteger(parts[0] ?? '', 'N'));
    } else {
      return invalidHash('scrypt parameters must list N, r, and p');
    }
  }
  validateScryptParams(N, r, p);
  return { N, r, p };
};

const splitScryptFields = (rest: string, separator: '$' | ':'): string[] => {
  const fields = rest.split(separator);
  if (/^v=\d+$/i.test(fields[0] ?? '')) {
    const version = fields.shift() ?? '';
    if (version.slice(2) !== '1') {
      return invalidHash('unsupported scrypt hash version');
    }
  }
  return fields;
};

const parseScryptHash = (trimmed: string): ParsedScryptUiPasswordHash => {
  const match = /^\$?scrypt([$:])(.+)$/i.exec(trimmed);
  if (!match) {
    return invalidHash('unrecognized scrypt hash');
  }
  const separator = match[1] === ':' ? ':' : '$';
  const fields = splitScryptFields(match[2] ?? '', separator);
  let params = { N: DEFAULT_SCRYPT_N, r: DEFAULT_SCRYPT_R, p: DEFAULT_SCRYPT_P };
  let saltField: string | undefined;
  let hashField: string | undefined;

  if (fields.length === 2) {
    [saltField, hashField] = fields;
  } else if (fields.length === 3) {
    params = parseScryptParams(fields[0] ?? '');
    saltField = fields[1];
    hashField = fields[2];
  } else if (fields.length === 5) {
    const N = resolveScryptN(parseInteger(fields[0] ?? '', 'N'));
    const r = parseInteger(fields[1] ?? '', 'r');
    const p = parseInteger(fields[2] ?? '', 'p');
    validateScryptParams(N, r, p);
    params = { N, r, p };
    saltField = fields[3];
    hashField = fields[4];
  } else {
    return invalidHash('scrypt hash must contain parameters, salt, and hash');
  }

  if (saltField === undefined || hashField === undefined) {
    return invalidHash('scrypt hash is missing salt or hash');
  }
  const salt = decodeHashField(saltField, 'salt');
  const hash = decodeHashField(hashField, 'hash');
  validateSaltAndHash(salt, hash);
  return { algorithm: 'scrypt', ...params, salt, hash };
};

const parsePbkdf2Params = (raw: string): number => {
  const text = raw.trim();
  if (!text) {
    return invalidHash('PBKDF2 parameters are blank');
  }
  let iterations: number;
  if (text.includes('=')) {
    const parts = text.split(',');
    if (parts.length !== 1) {
      return invalidHash('PBKDF2 parameters must use a single i= value');
    }
    const [key, value] = text.split('=', 2);
    const normalizedKey = (key ?? '').trim().toLowerCase();
    if (normalizedKey !== 'i' && normalizedKey !== 'iterations') {
      return invalidHash('unknown PBKDF2 parameter');
    }
    iterations = parseInteger(value ?? '', normalizedKey);
  } else {
    iterations = parseInteger(text, 'iterations');
  }
  if (iterations < MIN_PBKDF2_ITERATIONS || iterations > MAX_PBKDF2_ITERATIONS) {
    return invalidHash('PBKDF2 iterations are out of range');
  }
  return iterations;
};

const parsePbkdf2Hash = (trimmed: string): ParsedPbkdf2UiPasswordHash => {
  const match = /^\$?(pbkdf2-sha(?:256|512))([$:])(.+)$/i.exec(trimmed);
  if (!match) {
    return invalidHash('unrecognized PBKDF2 hash');
  }
  const algorithm = match[1]?.toLowerCase() === 'pbkdf2-sha512' ? 'pbkdf2-sha512' : 'pbkdf2-sha256';
  const separator = match[2] === ':' ? ':' : '$';
  const fields = match[3]?.split(separator) ?? [];
  if (/^v=\d+$/i.test(fields[0] ?? '')) {
    const version = fields.shift() ?? '';
    if (version.slice(2) !== '1') {
      return invalidHash('unsupported PBKDF2 hash version');
    }
  }
  let iterations = DEFAULT_PBKDF2_ITERATIONS;
  let saltField: string | undefined;
  let hashField: string | undefined;
  if (fields.length === 2) {
    [saltField, hashField] = fields;
  } else if (fields.length === 3) {
    iterations = parsePbkdf2Params(fields[0] ?? '');
    saltField = fields[1];
    hashField = fields[2];
  } else {
    return invalidHash('PBKDF2 hash must contain parameters, salt, and hash');
  }
  if (saltField === undefined || hashField === undefined) {
    return invalidHash('PBKDF2 hash is missing salt or hash');
  }
  const salt = decodeHashField(saltField, 'salt');
  const hash = decodeHashField(hashField, 'hash');
  validateSaltAndHash(salt, hash);
  return { algorithm, iterations, salt, hash };
};

export const parseUiPasswordHash = (value: string): ParsedUiPasswordHash | null => {
  const trimmed = value.trim();
  if (!trimmed || !UI_PASSWORD_HASH_PATTERN.test(trimmed)) {
    return null;
  }
  return /^\$?scrypt[$:]/i.test(trimmed)
    ? parseScryptHash(trimmed)
    : parsePbkdf2Hash(trimmed);
};

const encodeBase64 = (value: Buffer) => value.toString('base64').replace(/=+$/, '');

export const hashUiPassword = (password: string, options: HashUiPasswordOptions = {}): string => {
  const normalized = normalizeUiPassword(password);
  if (!normalized) {
    throw new Error('UI password cannot be blank.');
  }
  const N = options.N ?? DEFAULT_SCRYPT_N;
  const r = options.r ?? DEFAULT_SCRYPT_R;
  const p = options.p ?? DEFAULT_SCRYPT_P;
  validateScryptParams(N, r, p);
  const keyLength = options.keyLength ?? DEFAULT_SCRYPT_KEY_LENGTH;
  if (!Number.isInteger(keyLength) || keyLength < MIN_HASH_BYTES || keyLength > MAX_HASH_BYTES) {
    throw new Error(`Invalid UI password hash key length: expected ${MIN_HASH_BYTES} to ${MAX_HASH_BYTES} bytes.`);
  }
  const saltLength = options.saltLength ?? DEFAULT_SCRYPT_SALT_LENGTH;
  if (!Number.isInteger(saltLength) || saltLength < 1 || saltLength > MAX_SALT_BYTES) {
    throw new Error(`Invalid UI password hash salt length: expected 1 to ${MAX_SALT_BYTES} bytes.`);
  }
  const salt = options.salt ?? crypto.randomBytes(saltLength);
  if (!Buffer.isBuffer(salt) || salt.length === 0 || salt.length > MAX_SALT_BYTES) {
    throw new Error(`Invalid UI password hash salt: expected 1 to ${MAX_SALT_BYTES} bytes.`);
  }
  const hash = crypto.scryptSync(normalized, salt, keyLength, {
    N,
    r,
    p,
    maxmem: scryptMaxmem(N, r),
  });
  return `$scrypt$ln=${Math.log2(N)},r=${r},p=${p}$${encodeBase64(salt)}$${encodeBase64(hash)}`;
};

export const verifyParsedUiPasswordHash = (
  candidate: string,
  parsed: ParsedUiPasswordHash,
): boolean => {
  const normalizedCandidate = normalizeUiPassword(candidate);
  if (!normalizedCandidate) {
    return false;
  }
  try {
    if (parsed.algorithm === 'scrypt') {
      const derived = crypto.scryptSync(normalizedCandidate, parsed.salt, parsed.hash.length, {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: scryptMaxmem(parsed.N, parsed.r),
      });
      return crypto.timingSafeEqual(derived, parsed.hash);
    }
    const digest = parsed.algorithm === 'pbkdf2-sha512' ? 'sha512' : 'sha256';
    const derived = crypto.pbkdf2Sync(
      normalizedCandidate,
      parsed.salt,
      parsed.iterations,
      parsed.hash.length,
      digest,
    );
    return crypto.timingSafeEqual(derived, parsed.hash);
  } catch {
    return false;
  }
};

export const verifyUiPasswordHash = (candidate: string, hash: string): boolean => {
  try {
    const parsed = parseUiPasswordHash(hash);
    if (!parsed) {
      return false;
    }
    return verifyParsedUiPasswordHash(candidate, parsed);
  } catch {
    return false;
  }
};

export const createConfiguredUiPasswordVerifier = (configuredPassword: string) => {
  const normalizedConfigured = normalizeUiPassword(configuredPassword);
  if (isUiPasswordHash(normalizedConfigured)) {
    const parsed = parseUiPasswordHash(normalizedConfigured);
    if (!parsed) {
      throw new Error('Invalid UI password hash.');
    }
    return (candidate: string) => verifyParsedUiPasswordHash(candidate, parsed);
  }
  const salt = crypto.randomBytes(16);
  let expectedHash: Buffer | null = null;
  const readExpectedHash = () => {
    expectedHash ??= crypto.scryptSync(normalizedConfigured, salt, 64);
    return expectedHash;
  };
  return (candidate: string) => {
    if (!candidate) {
      return false;
    }
    const normalizedCandidate = normalizeUiPassword(candidate);
    if (!normalizedCandidate) {
      return false;
    }
    try {
      const candidateHash = crypto.scryptSync(normalizedCandidate, salt, 64);
      return crypto.timingSafeEqual(candidateHash, readExpectedHash());
    } catch {
      return false;
    }
  };
};
