import { z } from 'zod';
import { binding } from '../../native.js';

const list = binding<<T>(rows: unknown[], schema: z.ZodType<T>, reserved: null, max: number) => T[]>('sidebar.list');
export const sidebarSectionIdSchema = z.string().trim().min(1).max(64);
export const sidebarStringList = <T extends string>(schema: z.ZodType<T>) =>
  z.array(z.unknown()).transform(rows => list(rows, schema, null, Infinity));
