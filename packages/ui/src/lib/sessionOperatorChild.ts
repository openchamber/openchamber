import { z } from 'zod';

import { parseMetadata } from '@/lib/metadataParse';
import type { Metadata, PermissionRuleset, Session } from '@/lib/opencode/model';
import { withSessionWorkState } from '@/lib/sessionWorkMetadata';

const operatorChildLinkSchema = z.object({
  openchamber: z.object({ kind: z.literal('operator-child'), parentID: z.string().min(1) }),
});

const OPERATOR_CHILD_RULES = new Map([['question', 'deny'], ['openchamber_secret', 'deny'], ['openchamber_report', 'allow']]);

const openchamberSchema = z.object({ openchamber: z.record(z.string(), z.json()) });

export const operatorChildParentId = (metadata: Metadata | undefined): string | undefined => (
  parseMetadata(operatorChildLinkSchema, metadata).data?.openchamber.parentID
);

export const isOperatorChildSession = (session: Session | null | undefined): boolean => (
  operatorChildParentId(session?.metadata) !== undefined
);

export const metadataAfterTakeOver = (metadata: Metadata, now: number): Metadata => {
  const { kind: _kind, parentID: _parentID, report: _report, ...namespace } = openchamberSchema.safeParse(metadata).data?.openchamber ?? {};
  return withSessionWorkState({ ...metadata, openchamber: namespace }, 'open', now);
};

export const permissionsAfterTakeOver = (permissions: PermissionRuleset | undefined): PermissionRuleset => (
  (permissions ?? []).filter((rule) => !(rule.resource === '*' && OPERATOR_CHILD_RULES.get(rule.action) === rule.effect))
);
