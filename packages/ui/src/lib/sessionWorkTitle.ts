import { z } from 'zod';
import type { Metadata } from '@/lib/opencode/model';

const openchamberSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

const workTitleSchema = z.object({ title: z.string().trim().min(1) });
const userWorkTitleSchema = workTitleSchema.extend({ by: z.literal('user') });

export function carriedWorkTitleOwner(metadata: Metadata | undefined): 'user' | 'agent' {
  const value = userWorkTitleSchema.safeParse(openchamberSchema.safeParse(metadata).data?.openchamber.workTitle);
  return value.success ? 'user' : 'agent';
}

const openchamberNamespace = (metadata: Metadata | undefined) =>
  openchamberSchema.safeParse(metadata).data?.openchamber ?? {};

export function withOpenChamberNamespace(metadata: Metadata | undefined): Metadata {
  return { ...(metadata ?? {}), openchamber: openchamberNamespace(metadata) };
}

export function withUserWorkTitle(metadata: Metadata, title: string): Metadata {
  const namespace = openchamberNamespace(metadata);
  return { ...metadata, openchamber: { ...namespace, workTitle: { title, by: 'user' } } };
}
