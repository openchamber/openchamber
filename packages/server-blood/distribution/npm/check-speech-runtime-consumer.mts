import { createDictationRuntime, type DictationRuntimeDependencies } from '@openchamber/web/server/lib/dictation/runtime.js';
import { createDictationService, languageVoicesSchema, preferredSpeaker } from '@openchamber/web/server/lib/dictation/service.js';
import { registerTtsRoutes, speechVoiceHeaderValue } from '@openchamber/web/server/lib/tts/routes.js';
import { detectSayTtsCapability } from '@openchamber/web/server/lib/tts/capability-runtime.js';

export function start(deps: DictationRuntimeDependencies) {
  const service = createDictationService({ modelsDir: deps.modelsDir });
  const voice = preferredSpeaker(languageVoicesSchema.parse([]), 'uk');
  const header: string = speechVoiceHeaderValue(voice?.model ?? '');
  registerTtsRoutes(deps.app, { sayTTSCapability: detectSayTtsCapability(process) });
  const runtime = createDictationRuntime({ ...deps, service });
  return { header, stop: runtime.stop, status: service.getStatus({ provider: 'local' }) };
}
