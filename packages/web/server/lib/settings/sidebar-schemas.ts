import { z } from 'zod';

export const sidebarSectionIdSchema = z.string().trim().min(1).max(64);

export const sidebarStringList = <T extends string>(schema: z.ZodType<T>) => z.array(z.unknown()).transform((entries) => (
  [...new Set(entries.flatMap((entry) => {
    const parsed = schema.safeParse(entry);
    return parsed.success ? [parsed.data] : [];
  }))]
));
