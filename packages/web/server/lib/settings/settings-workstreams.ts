import { z } from 'zod';

const WORKSTREAMS_MAX = 64;
const workstreamSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).transform((value) => value.slice(0, 60)),
  archivedAt: z.unknown().transform((value) => (
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
  )),
}).transform(({ id, name, archivedAt }) => (
  archivedAt === undefined ? { id, name } : { id, name, archivedAt }
));

export type Workstream = z.infer<typeof workstreamSchema>;

export const sanitizeWorkstreams = (entries: readonly unknown[]): Workstream[] => {
  const result: Workstream[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const parsed = workstreamSchema.safeParse(entry);
    if (!parsed.success || seen.has(parsed.data.id) || result.length >= WORKSTREAMS_MAX) continue;
    seen.add(parsed.data.id);
    result.push(parsed.data);
  }
  return result;
};
