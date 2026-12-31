import { binding } from '../../native.js';
import { sourceControlProviderDescriptors as descriptors } from '../source-control/provider-descriptors.js';
import { isProviderId, isReservedProviderId } from '../source-control/provider-id.js';
import { allowsTopLevelProjects, joinProjectPath } from '../source-control/project-path.js';
import type * as Items from '../../../contracts/lib/tracked-items/items.js';
import type { TrackedThread, TrackedItem, TrackedItemInput } from '../../../contracts/lib/tracked-items/contracts.js';

const api = {
  descriptors, isProviderId, isReservedProviderId, allowsTopLevelProjects, joinProjectPath,
  origin(raw: string) {
    try {
      const { protocol, origin } = new URL(raw);
      return protocol === 'https:' || protocol === 'http:' ? origin.toLowerCase() : null;
    } catch {
      return null;
    }
  },
};

const parse = binding<(value: TrackedItemInput, client: typeof api) => TrackedItem | null>('tracked.parse');
const key = binding<(value: TrackedItem, client: typeof api) => string>('tracked.key');
const instance = binding<(value: TrackedThread, client: typeof api) => string>('tracked.instance');
const list = binding<(value: unknown, client: typeof api, limit: number) => Map<string, TrackedItem> | null>('tracked.list');
export const isPlainRecord = binding<typeof Items.isPlainRecord>('tracked.record');
export const isTrackedItemInput = binding<typeof Items.isTrackedItemInput>('tracked.record');
export const isCachedTrackedState = binding<typeof Items.isCachedTrackedState>('tracked.record');
export const isWorkItem = binding<typeof Items.isWorkItem>('tracked.work');
export function parseTrackedItem(value: TrackedItemInput & { kind: 'pull' | 'issue' | 'discussion' }): TrackedThread | null;
export function parseTrackedItem(value: TrackedItemInput): TrackedItem | null;
export function parseTrackedItem(value: TrackedItemInput) { return parse(value, api); }
export const threadInstance = (item: TrackedThread) => instance(item, api);
export const trackedItemKey = (item: TrackedItem) => key(item, api);
export const parseTrackedItems: typeof Items.parseTrackedItems = (value, limit) => list(value, api, limit);
