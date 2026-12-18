import type { DictationStartOptions } from './stream-manager.js';

const RESUME_OPTION_FIELDS = [
  'provider',
  'localModel',
  'localVocabulary',
  'openaiModel',
  'openaiBaseUrl',
  'openaiEndpointPath',
  'openaiKeyProvider',
  'openaiPrompt',
  'opencodeModel',
  'opencodePrompt',
  'language',
  'correct',
] as const;

function hasCompatibleResumeFields(value: unknown): value is {
  model?: unknown;
  baseUrl?: unknown;
  endpointPath?: unknown;
  keyProvider?: unknown;
  prompt?: unknown;
} {
  return value !== null && value !== undefined;
}

export function resumeOptionsOf(startOptions: DictationStartOptions) {
  const config = startOptions.openaiCompatible;
  const compatible = hasCompatibleResumeFields(config) ? config : undefined;
  const opencode = hasCompatibleResumeFields(startOptions.opencode) ? startOptions.opencode : undefined;
  return {
    provider: startOptions.provider === 'openai-compatible' || startOptions.provider === 'opencode' ? startOptions.provider : 'local',
    localModel: startOptions.localModel ?? null,
    localVocabulary: startOptions.localVocabulary ?? null,
    openaiModel: compatible?.model ?? null,
    openaiBaseUrl: compatible?.baseUrl ?? null,
    openaiEndpointPath: compatible?.endpointPath ?? null,
    openaiKeyProvider: compatible?.keyProvider ?? null,
    openaiPrompt: String(compatible?.prompt ?? '').trim() || null,
    opencodeModel: opencode?.model ?? null,
    opencodePrompt: String(opencode?.prompt ?? '').trim() || null,
    language: startOptions.language ?? null,
    correct: startOptions.correct === true,
  };
}

type ResumeOptions = ReturnType<typeof resumeOptionsOf>;

export function sameResumeOptions(a: ResumeOptions, b: ResumeOptions) {
  return RESUME_OPTION_FIELDS.every((field) => a[field] === b[field]);
}
