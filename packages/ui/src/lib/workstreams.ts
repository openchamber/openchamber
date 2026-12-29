import { z } from 'zod';
import { parseMetadata } from '@/lib/metadataParse';
import type { Metadata, Session } from '@/lib/opencode/model';

export const WORKSTREAM_NAME_MAX = 60;
export const WORKSTREAMS_MAX = 64;

export type Workstream = { id: string; name: string; archivedAt?: number };

const workstreamIdSchema = z.string().trim().min(1).max(64);
const workstreamNameSchema = z.string().trim().min(1).transform((value) => value.slice(0, WORKSTREAM_NAME_MAX));
const workstreamArchivedAtSchema = z.unknown().transform((value): number | undefined => (
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
));

export const workstreamSchema = z.object({
  id: workstreamIdSchema,
  name: workstreamNameSchema,
  archivedAt: workstreamArchivedAtSchema.optional(),
}).transform(({ id, name, archivedAt }) => (
  archivedAt === undefined ? { id, name } : { id, name, archivedAt }
));

export const workstreamsSchema = z.array(z.unknown()).transform((stored): Workstream[] => {
  const workstreams: Workstream[] = [];
  const seen = new Set<string>();
  for (const raw of stored) {
    const parsed = workstreamSchema.safeParse(raw);
    if (!parsed.success || seen.has(parsed.data.id) || workstreams.length >= WORKSTREAMS_MAX) continue;
    seen.add(parsed.data.id);
    workstreams.push(parsed.data);
  }
  return workstreams;
});

export const createWorkstreamId = (): string => (
  `w${Date.now().toString(36)}${Math.floor(Math.random() * 0x100000).toString(36)}`
);

export const resolveWorkstreamId = (
  workstreams: readonly Workstream[],
  workstreamId: string | null | undefined,
): string | null => (
  workstreamId && workstreams.some((workstream) => workstream.id === workstreamId) ? workstreamId : null
);

const workstreamMetadataSchema = z.object({
  openchamber: z.object({
    workstream: z.object({ id: z.string().trim().min(1).max(64) }),
  }),
});

const openchamberSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

export const getSessionWorkstreamId = (session: Session | null | undefined): string | null => {
  const parsed = parseMetadata(workstreamMetadataSchema, session?.metadata);
  return parsed.success ? parsed.data.openchamber.workstream.id : null;
};

export const withSessionWorkstream = (metadata: Metadata, workstreamId: string | null): Metadata => {
  const namespace = openchamberSchema.safeParse(metadata).data?.openchamber ?? {};
  const current = workstreamMetadataSchema.safeParse(metadata).data?.openchamber.workstream;
  if (workstreamId === null) {
    if (!current) return metadata;
    const rest = { ...namespace };
    delete rest.workstream;
    return { ...metadata, openchamber: rest };
  }
  if (current?.id === workstreamId) return metadata;
  return { ...metadata, openchamber: { ...namespace, workstream: { id: workstreamId } } };
};
