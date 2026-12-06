import { z } from 'zod';

import { isDeviceId, isNamespace } from './ids.ts';
import { base64UrlBytesSchema, positiveUint32Schema, timestampSchema, uint32Schema } from './json.ts';
import { isObjectId } from './object-id.ts';

const versionSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const base64UrlSchema = z.string().regex(/^[A-Za-z0-9_-]*$/);
const oidSchema = z.string().refine(isObjectId, 'Invalid object id');
const namespaceSchema = z.string().refine(isNamespace, 'Invalid namespace');
const deviceIdSchema = z.string().refine(isDeviceId, 'Invalid device id');
const digestSchema = base64UrlBytesSchema(32);
const blobIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

export const syncOverviewSchema = z.object({
  syncEpoch: versionSchema,
  generation: positiveUint32Schema,
  quota: z.object({ used: versionSchema, limit: versionSchema }),
  namespaces: z.array(z.object({ namespace: namespaceSchema, version: versionSchema, bytes: versionSchema, items: versionSchema })),
});
export type SyncOverview = z.infer<typeof syncOverviewSchema>;

export const syncItemSchema = z.object({
  oid: oidSchema,
  version: versionSchema,
  deleted: z.boolean(),
  size: versionSchema,
  generation: positiveUint32Schema,
  body: base64UrlSchema.optional(),
  blobId: blobIdSchema.optional(),
  writer: deviceIdSchema,
  updatedAt: timestampSchema,
}).refine((item) => (item.body === undefined) !== (item.blobId === undefined), 'An item has a body or a blob id');
export type SyncItem = z.infer<typeof syncItemSchema>;

export const pullPageSchema = z.object({
  version: versionSchema,
  through: versionSchema,
  floor: versionSchema,
  items: z.array(syncItemSchema),
});
export type PullPage = z.infer<typeof pullPageSchema>;

export const snapshotPageSchema = z.object({
  at: versionSchema,
  items: z.array(syncItemSchema),
  nextAfter: oidSchema.nullable(),
});
export type SnapshotPage = z.infer<typeof snapshotPageSchema>;

export const commitItemSchema = z.object({
  oid: oidSchema,
  deleted: z.boolean(),
  body: base64UrlSchema.optional(),
  blobId: blobIdSchema.optional(),
  size: versionSchema,
  digest: digestSchema,
}).refine((item) => (item.body === undefined) !== (item.blobId === undefined), 'An item has a body or a blob id');
export type CommitItem = z.infer<typeof commitItemSchema>;

export const commitRequestSchema = z.object({
  baseVersion: versionSchema,
  incarnation: base64UrlBytesSchema(16),
  generation: positiveUint32Schema,
  commitId: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  items: z.array(commitItemSchema).min(1).max(500),
});
export type CommitRequest = z.infer<typeof commitRequestSchema>;

export const commitResponseSchema = z.object({ version: versionSchema });

export const blobUploadResponseSchema = z.object({ blobId: blobIdSchema });

export const syncErrorCodes = [
  'version_conflict', 'generation_stale', 'rotation_required', 'quota_exceeded', 'item_too_large', 'duplicate_oid',
  'blob_not_staged', 'cursor_expired', 'not_enrolled', 'rate_limited', 'bad_envelope', 'unknown_namespace',
  'incarnation_changed', 'head_changed', 'already_set_up', 'keys_not_set_up', 'already_enrolled', 'enrolment_exists',
  'enrolment_not_pending', 'no_recovery', 'bad_admission', 'invalid_head', 'bad_signature', 'fork_detected',
  'keyspace_forbidden', 'keyspace_deleted', 'storage_not_enabled', 'invalid_request', 'not_found',
] as const;
export type SyncErrorCode = (typeof syncErrorCodes)[number];

export const syncErrorSchema = z.object({
  error: z.enum(syncErrorCodes),
  currentVersion: versionSchema.optional(),
  generation: positiveUint32Schema.optional(),
  used: versionSchema.optional(),
  limit: versionSchema.optional(),
  retryAfter: versionSchema.optional(),
});
export type SyncError = z.infer<typeof syncErrorSchema>;

const headWireSchema = z.object({ bytes: base64UrlSchema, signature: base64UrlSchema });
export type HeadWire = z.infer<typeof headWireSchema>;

export const keysStatusSchema = z.object({
  state: z.enum(['none', 'ready']),
  incarnation: base64UrlBytesSchema(16).nullable(),
  generation: uint32Schema,
  head: z.object({ seq: versionSchema, digest: digestSchema }).nullable(),
  enrolled: z.boolean(),
  revocations: z.array(deviceIdSchema),
  hasRecovery: z.boolean(),
  pendingEnrolments: z.array(z.object({
    id: deviceIdSchema,
    deviceId: deviceIdSchema,
    createdAt: timestampSchema,
    encPub: base64UrlBytesSchema(65).optional(),
    signPub: base64UrlBytesSchema(65).optional(),
    enrolNonce: base64UrlBytesSchema(16).optional(),
    tag: digestSchema.optional(),
  })),
  devices: z.array(z.object({ id: deviceIdSchema, kind: z.string(), name: z.string().nullable() })),
});
export type KeysStatus = z.infer<typeof keysStatusSchema>;

export const headsResponseSchema = z.object({ heads: z.array(headWireSchema) });

export const setupRequestSchema = z.object({
  head: headWireSchema,
  keyring: base64UrlSchema,
  wrap: base64UrlSchema,
  recoveryWrap: base64UrlSchema,
  recoveryBox: base64UrlSchema,
  recoveryAdmissionHash: digestSchema,
});

export const enrolmentRequestSchema = z.object({
  id: deviceIdSchema,
  encPub: base64UrlBytesSchema(65),
  signPub: base64UrlBytesSchema(65),
  enrolNonce: base64UrlBytesSchema(16),
  tag: digestSchema,
});

export const enrolmentStatusSchema = z.object({
  status: z.enum(['pending', 'approved', 'denied', 'expired', 'failed', 'cancelled']),
  wrap: base64UrlSchema.optional(),
});

export const approveEnrolmentRequestSchema = z.object({
  prevHead: digestSchema,
  head: headWireSchema,
  wrap: base64UrlSchema,
});

export const rotateRequestSchema = z.object({
  prevHead: digestSchema,
  head: headWireSchema,
  keyring: base64UrlSchema,
  wraps: z.array(z.object({ deviceId: deviceIdSchema, wrap: base64UrlSchema })),
  recoveryWrap: base64UrlSchema,
  namespaces: z.array(z.object({ namespace: namespaceSchema, baseVersion: versionSchema, cutover: commitItemSchema })),
  newRecovery: z.object({ recoveryBox: base64UrlSchema, recoveryAdmissionHash: digestSchema }).optional(),
});

export const recoveryOpenRequestSchema = z.object({ admission: base64UrlBytesSchema(32) });

export const recoveryOpenResponseSchema = z.object({
  recoveryBox: base64UrlSchema,
  recoveryWrap: base64UrlSchema,
  heads: z.array(headWireSchema),
  keyring: base64UrlSchema,
});

export const addSelfRequestSchema = approveEnrolmentRequestSchema;

export const CHANNEL_SUBPROTOCOL = 'openchamber.channel';
export const channelTokenProtocol = (token: string): string => `token.${token}`;

export const channelMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('sync'), namespace: namespaceSchema, version: versionSchema }),
  z.object({ t: z.literal('enrolment') }),
  z.object({ t: z.literal('keys') }),
  z.object({ t: z.literal('revoked') }),
  z.object({ t: z.literal('inbox') }),
  z.object({ t: z.literal('share-state'), shareId: z.string().min(1).max(64) }),
]);
export type ChannelMessage = z.infer<typeof channelMessageSchema>;
