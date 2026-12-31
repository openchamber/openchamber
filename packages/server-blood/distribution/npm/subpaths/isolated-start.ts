import { z } from 'zod';
import { spaceWindowUrl } from './lib/spaces/layout.js';
import { providerIdSchema } from './lib/spaces/space-records.js';

export const START_CONFIG_VARIABLE = 'OPENCODE_CONFIG_CONTENT';
export const WINDOW_PLACEHOLDER_KEY = 'space-window';
const settings = z.strictObject({ baseURL: z.string(), apiKey: z.literal(WINDOW_PLACEHOLDER_KEY) });
const start = z.strictObject({ providers: z.record(providerIdSchema, z.strictObject({ settings })) });
export function isStartConfig(text: string) {
  try {
    const config = start.parse(JSON.parse(text));
    return Object.entries(config.providers).every(([id, value]) => value.settings.baseURL === spaceWindowUrl(id));
  } catch { return false; }
}
