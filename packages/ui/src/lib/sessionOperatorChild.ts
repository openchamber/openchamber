import { z } from 'zod';

import { parseMetadata } from '@/lib/metadataParse';
import type { Metadata, PermissionRuleset, Session } from '@/lib/opencode/model';
import { withSessionWorkState } from '@/lib/sessionWorkMetadata';

const operatorChildLinkSchema = z.object({
  openchamber: z.object({ kind: z.literal('operator-child'), parentID: z.string().min(1) }),
});

const remoteOwnerLinkSchema = z.object({
  openchamber: z.object({
    kind: z.literal('operator-child'),
    remoteOwner: z.object({ hub: z.string().min(1), hubLabel: z.string(), sessionId: z.string().min(1) }),
  }),
});

const OPERATOR_CHILD_RULES = new Map([['question', 'deny'], ['openchamber_secret', 'deny'], ['openchamber_report', 'allow']]);

const openchamberSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

type RemoteOwner = z.infer<typeof remoteOwnerLinkSchema>['openchamber']['remoteOwner'];

export const operatorChildRemoteOwner = (metadata: Metadata | undefined): RemoteOwner | undefined => (
  parseMetadata(remoteOwnerLinkSchema, metadata).data?.openchamber.remoteOwner
);

export const operatorChildParentId = (metadata: Metadata | undefined): string | undefined => (
  operatorChildRemoteOwner(metadata) ? undefined : parseMetadata(operatorChildLinkSchema, metadata).data?.openchamber.parentID
);

export const isOperatorChildSession = (session: Pick<Session, 'metadata'> | null | undefined): boolean => (
  operatorChildParentId(session?.metadata) !== undefined || operatorChildRemoteOwner(session?.metadata) !== undefined
);

export const metadataAfterTakeOver = (metadata: Metadata, now: number): Metadata => {
  const { kind: _kind, parentID: _parentID, report: _report, remoteOwner: _remoteOwner, authority: _authority, ...namespace } = openchamberSchema.safeParse(metadata).data?.openchamber ?? {};
  return withSessionWorkState({ ...metadata, openchamber: namespace }, 'open', now);
};

export const permissionsAfterTakeOver = (permissions: PermissionRuleset | undefined): PermissionRuleset => (
  (permissions ?? []).filter((rule) => !(rule.resource === '*' && OPERATOR_CHILD_RULES.get(rule.action) === rule.effect))
);
