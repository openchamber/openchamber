import { binding } from '../../../native.js';

const resolve = binding<(model: string, type: string, code: string) => string>('speechLocal.language');

export function resolveModelLanguage(modelId: string | undefined, modelType: string, language: string | undefined) {
  const code = String(language ?? '').trim().toLowerCase().split(/[-_]/)[0];
  return code ? resolve(modelId ?? '', modelType, code) : '';
}
