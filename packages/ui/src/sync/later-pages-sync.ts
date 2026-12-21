import { isVSCodeRuntime } from '@/lib/desktop';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { applyLaterPages, applyLaterPagesSnapshot, laterPagesSnapshotSchema, setLaterPagesHostRead } from './later-pages';

const isLaterPagesAvailable = (): boolean => !isVSCodeRuntime();

let newestRead = 0;

const hydrateLaterPages = async (): Promise<void> => {
  if (!isLaterPagesAvailable()) return;
  const runtimeKey = getRuntimeKey();
  const read = ++newestRead;
  const isCurrent = () => read === newestRead && runtimeKey === getRuntimeKey();
  setLaterPagesHostRead('loading');
  try {
    const response = await runtimeFetch('/api/openchamber/render/later', { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Later pages failed to load (${response.status})`);
    const parsed = laterPagesSnapshotSchema.safeParse(await response.json());
    if (!parsed.success) throw new Error('Invalid later pages response');
    if (!isCurrent()) return;
    applyLaterPagesSnapshot(parsed.data);
    setLaterPagesHostRead('loaded');
  } catch (error) {
    if (isCurrent()) setLaterPagesHostRead('failed');
    throw error;
  }
};

export const retryLaterPages = (): Promise<void> => hydrateLaterPages().catch(() => undefined);

export const subscribeLaterPagesSync = (runtimeKey: string): (() => void) => {
  if (!isLaterPagesAvailable()) return () => undefined;
  void hydrateLaterPages().catch(() => undefined);
  return subscribeOpenchamberEvents((event) => {
    if (runtimeKey !== getRuntimeKey()) return;
    if (event.type === 'event-stream-ready') void hydrateLaterPages().catch(() => undefined);
    else if (event.type === 'openchamber:render-later.updated') {
      applyLaterPages(event.properties.revision, event.properties.sessionID, event.properties.pages);
    }
  });
};
