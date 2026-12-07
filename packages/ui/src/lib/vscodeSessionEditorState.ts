import { z } from 'zod';

export const vscodeSessionDraftSchema = z.object({
  directory: z.string().trim().min(1).max(4096).optional(),
  targetFolderId: z.string().trim().min(1).max(512).optional(),
  lead: z.boolean().optional(),
});

export const vscodeSessionEditorStateSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('session'), sessionId: z.string().trim().min(1).max(512) }),
  z.object({
    kind: z.literal('draft'),
    draft: vscodeSessionDraftSchema,
    composer: z.literal('parallel').optional(),
  }),
]);

export type VSCodeSessionDraft = z.infer<typeof vscodeSessionDraftSchema>;
export type VSCodeSessionEditorState = z.infer<typeof vscodeSessionEditorStateSchema>;
