import type { JsonValue } from '@opencode/client';

import { generateSmallModelText } from '../../small-model/index.js';

export const STRUCTURED_OUTPUT_UNSUPPORTED = 'structured-output-unsupported';

export interface QuickPushStructuredRequest {
  system: string;
  prompt: string;
  directory: string;
  responseSchema?: JsonValue;
  preferredProviderID?: string;
  preferredModelID?: string;
}

export type QuickPushTextGenerator = (request: QuickPushStructuredRequest) => Promise<string>;

export interface QuickPushGenerationFailure {
  code?: string;
  message?: string;
  status?: number;
  reason?: string;
}

export const isQuickPushGenerationFailure = (value: unknown): value is QuickPushGenerationFailure => (
  value !== null && value !== undefined
);

export const generateQuickPushStructuredText: QuickPushTextGenerator = async (request) => {
  const result = await generateSmallModelText({
    system: request.system,
    prompt: request.prompt,
    directory: request.directory,
    responseSchema: request.responseSchema,
    preferredProviderID: request.preferredProviderID,
    preferredModelID: request.preferredModelID,
    onOverflow: 'truncate',
  });
  return result.text;
};
