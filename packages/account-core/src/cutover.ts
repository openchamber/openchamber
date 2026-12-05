import { z } from 'zod';

import { base64UrlBytesSchema, encodeCanonicalJson, parseCanonicalJson, positiveUint32Schema, sequenceSchema } from './json.ts';
import { isObjectId } from './object-id.ts';

export const cutoverManifestSchema = z.strictObject({
  v: z.literal(1),
  generation: positiveUint32Schema,
  objects: z.record(z.string().refine(isObjectId, 'Invalid object id'), z.tuple([sequenceSchema, base64UrlBytesSchema(32)])),
});
export type CutoverManifest = z.infer<typeof cutoverManifestSchema>;

export const CUTOVER_CONTENT_TYPE = 'application/vnd.openchamber.cutover+json';

export const encodeCutover = (manifest: CutoverManifest): Uint8Array => {
  const objects = Object.fromEntries(Object.entries(manifest.objects).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
  return encodeCanonicalJson(cutoverManifestSchema, { ...manifest, objects });
};

export const parseCutover = (bytes: Uint8Array): CutoverManifest => parseCanonicalJson(bytes, cutoverManifestSchema);

export type KnownObject = { q: number; digest: string } | null;

export type ObjectCandidate = {
  oid: string;
  derivedOid: string;
  q: number;
  digest: string;
  generation: number;
};

export type AcceptanceContext = {
  currentGeneration: number;
  known: KnownObject;
  cutover: CutoverManifest | null;
};

export type RejectReason = 'oid-mismatch' | 'stale-object' | 'equivocation' | 'not-in-cutover';
export type Acceptance = { accept: true; seen: boolean } | { accept: false; reason: RejectReason };

export const acceptObject = (candidate: ObjectCandidate, context: AcceptanceContext): Acceptance => {
  if (candidate.derivedOid !== candidate.oid) return { accept: false, reason: 'oid-mismatch' };
  if (candidate.generation < context.currentGeneration) {
    const listed = context.cutover?.objects[candidate.oid];
    if (!listed || context.cutover?.generation !== context.currentGeneration || listed[0] !== candidate.q || listed[1] !== candidate.digest) {
      return { accept: false, reason: 'not-in-cutover' };
    }
  }
  const { known } = context;
  if (known) {
    if (candidate.q < known.q) return { accept: false, reason: 'stale-object' };
    if (candidate.q === known.q) {
      return candidate.digest === known.digest ? { accept: true, seen: true } : { accept: false, reason: 'equivocation' };
    }
  }
  return { accept: true, seen: false };
};
