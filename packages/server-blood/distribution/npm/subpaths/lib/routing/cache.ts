import { z } from 'zod';
import { binding } from '../../native.js';
import { BUILTIN_CATEGORIES } from './defaults.js';
import type * as API from '../../../contracts/lib/routing/cache.js';
export type { CacheHoldCategoryInput } from '../../../contracts/lib/routing/cache.js';

export const PROMPT_CACHE_TTL_MS = 300000;
const hold = binding<(input: API.CacheHoldCategoryInput, builtins: typeof BUILTIN_CATEGORIES) => ReturnType<typeof API.cacheHoldCategory>>('routing.hold');
export const cacheHoldCategory: typeof API.cacheHoldCategory = input => hold(input, BUILTIN_CATEGORIES);
const warming = z.union([z.boolean(), z.object({ duration: z.string().optional() })]);
const entries = z.array(z.object({ info: z.object({ warming: warming.optional() }).nullish() }));
const warmWindow = binding<(setting: z.output<typeof warming> | undefined) => number>('routing.warm');
export const warmWindowMs: typeof API.warmWindowMs = config =>
  warmWindow(entries.safeParse(config).data?.findLast(entry => entry.info?.warming !== undefined)?.info?.warming);
