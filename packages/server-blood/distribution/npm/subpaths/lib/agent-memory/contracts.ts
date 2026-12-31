import { z } from 'zod';
import { isRecord, isString } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/agent-memory/contracts.js';
export type * from '../../../contracts/lib/agent-memory/contracts.js';

const kind = z.enum(['fact', 'preference', 'reference']);
export const isMemoryText: typeof API.isMemoryText = isString;
export const isMemoryRecord: typeof API.isMemoryRecord = isRecord;
export const isMemoryType: typeof API.isMemoryType = (value): value is API.MemoryType => kind.safeParse(value).success;
export const isMemoryTimestamp: typeof API.isMemoryTimestamp = (value): value is number => Number.isFinite(value);
