import { z } from 'zod';
import { OPENCHAMBER_SDK_API_VERSION, OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';

export const envelope = {
  channel: z.literal(OPENCHAMBER_SDK_CHANNEL),
  v: z.literal(OPENCHAMBER_SDK_API_VERSION),
};

export const httpUrlSchema = z.string().min(1).max(2_048).refine(
  (value) => /^https?:\/\//i.test(value) && URL.canParse(value), { message: 'must be an http(s) URL' },
);
