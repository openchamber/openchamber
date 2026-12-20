import { z } from 'zod';
import type { ScheduledTaskProvenance } from '../scheduled-tasks/existing-session.js';
import { isRecord } from '../shared/object-guards.js';

export interface ScheduledPromptMetadata {
  source: 'openchamber-schedule';
  schedule: { id: string; name?: string };
}

const nameSchema = z.string().trim().min(1);
const fieldsSchema = z.object({
  projectId: nameSchema,
  taskId: nameSchema,
  scheduled: z.literal(true).optional().catch(undefined),
  taskName: nameSchema.optional().catch(undefined),
});

const provenanceSchema = z.unknown().transform((value): ScheduledTaskProvenance | null => {
  if (!isRecord(value)) return null;
  const fields = fieldsSchema.safeParse(value);
  if (!fields.success) throw new TypeError('invalid scheduledTask provenance');
  const { projectId, taskId, scheduled, taskName } = fields.data;
  const provenance: ScheduledTaskProvenance = { projectId, taskId };
  if (scheduled) provenance.scheduled = true;
  if (taskName) provenance.taskName = taskName;
  return provenance;
});
export const parseScheduledProvenance = provenanceSchema.parse;

export const scheduledPromptMetadata = ({ taskId, taskName }: ScheduledTaskProvenance): ScheduledPromptMetadata => ({
  source: 'openchamber-schedule',
  schedule: taskName ? { id: taskId, name: taskName } : { id: taskId },
});
