import { z } from 'zod';

import type { Session } from '@/lib/opencode/model';
import { parseMetadata } from '@/lib/metadataParse';
import type { SessionProjectContextPins } from '@/lib/sessionKnowledgeApi';

export type SessionKnowledgePins = {
  notes: string[];
  plans: string[];
  copies: { notes: string[]; plans: string[] };
};

const ids = z.array(z.string().catch('')).catch([]).transform((values) => [
  ...new Set(values.map((value) => value.trim()).filter(Boolean)),
]);

const copies = z.array(z.object({ kind: z.enum(['note', 'plan']), id: z.string() })).catch([]);

const pinsSchema = z.object({
  openchamber: z.object({
    project_context_pins: z.object({
      notes: ids.optional(),
      plans: ids.optional(),
      copies: copies.optional(),
    }),
  }),
}).transform(({ openchamber: { project_context_pins: pins } }): SessionKnowledgePins => ({
  notes: pins.notes ?? [],
  plans: pins.plans ?? [],
  copies: {
    notes: (pins.copies ?? []).flatMap((copy) => (copy.kind === 'note' ? [copy.id] : [])),
    plans: (pins.copies ?? []).flatMap((copy) => (copy.kind === 'plan' ? [copy.id] : [])),
  },
}));

const NO_SESSION_KNOWLEDGE_PINS: SessionKnowledgePins = { notes: [], plans: [], copies: { notes: [], plans: [] } };

export const readSessionKnowledgePins = (session: Pick<Session, 'metadata'> | null | undefined): SessionKnowledgePins | null => {
  if (!session) return null;
  return parseMetadata(pinsSchema, session.metadata).data ?? NO_SESSION_KNOWLEDGE_PINS;
};

export const sessionKnowledgePinsKey = (pinned: SessionProjectContextPins): string => (
  `${[...pinned.notes].sort().join('\u0001')}\u0000${[...pinned.plans].sort().join('\u0001')}`
);

export const pinnedIdsOf = (pins: SessionKnowledgePins): SessionProjectContextPins => ({
  notes: [...pins.notes, ...pins.copies.notes],
  plans: [...pins.plans, ...pins.copies.plans],
});
