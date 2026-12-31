import { z } from 'zod';
import { videoModelUpdateSchema } from '../../host-shared/lib/opencode/video-model-config.js';
import type { BridgeResponse } from './bridge';
import type { BridgeMessageInput } from './bridge-config-runtime';
import { compactionUpdateSchema } from './opencode-config-v2';
import { setCompactionSettings, setVideoModel, setWarmingEnabled } from './opencodeConfig';

type Setting = 'api:config/warming' | 'api:config/video-model' | 'api:config/compaction';

export function saveBehaviorSetting(type: Setting, { id, payload }: BridgeMessageInput): BridgeResponse {
  const saved = ({ changed }: { changed: boolean }) => ({ id, type, success: true, data: { success: true, changed } });
  const invalid = (error: string) => ({ id, type, success: false, error });
  switch (type) {
    case 'api:config/warming': {
      const parsed = z.object({ enabled: z.boolean() }).safeParse(payload);
      return parsed.success ? saved(setWarmingEnabled(parsed.data.enabled)) : invalid('enabled must be a boolean');
    }
    case 'api:config/video-model': {
      const parsed = videoModelUpdateSchema.safeParse(payload);
      return parsed.success ? saved(setVideoModel(parsed.data.model)) : invalid('Expected a providerID/modelID or null');
    }
    case 'api:config/compaction': {
      const parsed = compactionUpdateSchema.safeParse(payload ?? {});
      return parsed.success ? saved(setCompactionSettings(parsed.data))
        : invalid('buffer must be a token count, a share such as "20%" or null, keepTokens a token count or null, auto and background booleans');
    }
  }
}
