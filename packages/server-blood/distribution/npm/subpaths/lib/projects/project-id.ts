import { createHash } from 'node:crypto';

export function createProjectIdFromPath(directory: string) {
  const path = (directory.replaceAll('\\', '/').replace(/\/+$/, '') || directory).trim();
  return path ? `path_${Buffer.from(path).toString('base64url')}` : '';
}

export function projectPathFromId(id: string) {
  if (!id.startsWith('path_') || !/^[a-zA-Z0-9_-]+$/.test(id.slice(5))) return '';
  return Buffer.from(id.slice(5), 'base64url').toString('utf8');
}

export function projectConfigFileStemOf(id: string) {
  if (id.length <= 200) return id;
  return `path_sha256_${createHash('sha256').update(id).digest('hex')}`;
}
