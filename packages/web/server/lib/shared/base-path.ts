const BASE_PATH_ENV = 'OPENCHAMBER_BASE_PATH';
const BASE_PATH_SEGMENT = /^[A-Za-z0-9._~-]+$/;
const MAX_LENGTH = 512;

const RESERVED_BASE_PATHS = new Set([
  '/api',
  '/auth',
  '/health',
  '/linear',
  '/assets',
  '/manifest.webmanifest',
  '/sw.js',
]);

export interface BasePathEnvironment {
  OPENCHAMBER_BASE_PATH?: string | undefined;
}

export const normalizeBasePath = (raw: string | undefined): string => {
  if (raw === undefined) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '/') return '';

  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const normalized = withLeadingSlash.replace(/\/+$/, '');
  if (!normalized) return '';

  if (normalized.length > MAX_LENGTH) {
    throw new Error(`Invalid ${BASE_PATH_ENV}: longer than ${MAX_LENGTH} characters.`);
  }

  const segments = normalized.slice(1).split('/');
  if (!segments.every((segment) => BASE_PATH_SEGMENT.test(segment) && segment !== '.' && segment !== '..')) {
    throw new Error(`Invalid ${BASE_PATH_ENV} "${raw}": expected a URL path prefix such as /openchamber.`);
  }

  if (RESERVED_BASE_PATHS.has(normalized.toLowerCase())) {
    throw new Error(`Invalid ${BASE_PATH_ENV} "${raw}": "${normalized}" is a server route.`);
  }

  return normalized;
};

export const resolveBasePath = (env: BasePathEnvironment): string => normalizeBasePath(env.OPENCHAMBER_BASE_PATH);

export const withBasePath = (basePath: string, path: string): string => {
  if (!basePath) return path;
  return path.startsWith('/') ? `${basePath}${path}` : `${basePath}/${path}`;
};

export const stripBasePath = (url: string, basePath: string): string => {
  if (!basePath) return url;
  if (url === basePath) return '/';
  if (url.startsWith(`${basePath}/`)) return url.slice(basePath.length);
  if (url.startsWith(`${basePath}?`) || url.startsWith(`${basePath}#`)) return `/${url.slice(basePath.length)}`;
  return url;
};

const ABSOLUTE_REQUEST_TARGET = /^([a-z][a-z\d+.-]*:\/\/[^/?#]*)(.*)$/i;

export const stripBasePathFromRequestUrl = (url: string, basePath: string): string => {
  if (!basePath) return url;
  const absolute = ABSOLUTE_REQUEST_TARGET.exec(url);
  if (!absolute) return stripBasePath(url, basePath);
  return `${absolute[1]}${stripBasePath(absolute[2] || '/', basePath)}`;
};
