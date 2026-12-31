import { binding } from './native.js';
import { withoutRetiredMetadataKeys } from './lib/opencode/stored-session-state.js';
import type * as API from '../contracts/lib/opencode/proxy.js';

const project = binding<{
  <T>(row: T, single: true, strip: typeof withoutRetiredMetadataKeys): T | API.SanitizedSessionListItem;
  <T>(page: T, single: false, strip: typeof withoutRetiredMetadataKeys): T | unknown[];
}>('core.proxySessions');
export const sanitizeSessionListItem: typeof API.sanitizeSessionListItem = row => project(row, true, withoutRetiredMetadataKeys);
export const sanitizeSessionListPayload: typeof API.sanitizeSessionListPayload = page => project(page, false, withoutRetiredMetadataKeys);
export const applyOwnedArchiveState = binding<typeof API.applyOwnedArchiveState>('core.proxyArchive');
