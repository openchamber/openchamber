import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/message-queue/scheduled-provenance.js';
export type { ScheduledPromptMetadata } from '../../../contracts/lib/message-queue/scheduled-provenance.js';

export const parseScheduledProvenance = binding<typeof API.parseScheduledProvenance>('mqSchedule.provenance');
export const scheduledPromptMetadata = binding<typeof API.scheduledPromptMetadata>('mqSchedule.metadata');
