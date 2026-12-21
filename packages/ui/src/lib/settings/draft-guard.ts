import { captureRuntimeInstance } from '@/lib/runtime-switch';

export function captureDraftGuard<T>(draft: T, readDraft: () => T) {
  const runtimeActive = captureRuntimeInstance();
  return { runtimeActive, draftActive: () => runtimeActive() && readDraft() === draft };
}
