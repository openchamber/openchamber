import { z } from 'zod';
import type { SanitizedSettings, SettingsDocument } from './settings-helpers.js';

const messageSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(80),
  text: z.string().max(10_000).refine((text) => text.trim().length > 0),
  projectId: z.string().min(1).optional(),
});

export const sanitizeQuickMessages = (candidate: SettingsDocument, result: SanitizedSettings) => {
  if (!Array.isArray(candidate.quickMessages)) return;
  const byId = new Map<string, z.infer<typeof messageSchema>>();
  for (const entry of candidate.quickMessages) {
    const parsed = messageSchema.safeParse(entry);
    if (parsed.success && !byId.has(parsed.data.id)) byId.set(parsed.data.id, parsed.data);
  }
  if (candidate.quickMessages.length === 0 || byId.size > 0) result.quickMessages = [...byId.values()].slice(0, 50);
};
