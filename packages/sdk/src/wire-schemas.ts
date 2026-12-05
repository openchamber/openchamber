import { z } from 'zod';
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';

export const envelope = {
  channel: z.literal(OPENCHAMBER_SDK_CHANNEL),
  v: z.literal(OPENCHAMBER_SDK_API_VERSION),
};
