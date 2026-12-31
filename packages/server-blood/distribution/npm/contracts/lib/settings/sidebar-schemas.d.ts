import { z } from 'zod';
export declare const sidebarSectionIdSchema: z.ZodString;
export declare const sidebarStringList: <T extends string>(schema: z.ZodType<T>) => z.ZodPipe<z.ZodArray<z.ZodUnknown>, z.ZodTransform<T[], unknown[]>>;
