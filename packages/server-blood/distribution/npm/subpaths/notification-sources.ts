import type { IncomingMessage } from 'node:http';
import { decodeDirectoryHeader } from './lib/shared/directory-header.js';

type DirectoryRequest = Pick<IncomingMessage, 'headers'> & Partial<Pick<IncomingMessage, 'rawHeaders'>>;
export function directoryHeaderValues({ headers, rawHeaders = [] }: DirectoryRequest) {
  const values: string[] = [];
  for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
    if (rawHeaders[i]?.toLowerCase() === 'x-opencode-directory' && rawHeaders[i + 1] !== undefined) values.push(rawHeaders[i + 1]);
  }
  if (values.length > 1) return values;
  const value = headers['x-opencode-directory'];
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}
export function requestedDirectories(req: DirectoryRequest, url: URL) {
  const directories = [...url.searchParams.getAll('directory'), ...url.searchParams.getAll('location[directory]')];
  for (const header of directoryHeaderValues(req)) {
    if (header.length) directories.push(decodeDirectoryHeader(header, req.headers['x-opencode-directory-encoding']));
  }
  return directories;
}
export const isSafetyHoldMessage = (message: string) => /^Held by safety net(?: · [a-z_]+)?$/.test(message);
