import { optOutOfPowerThrottling } from './power-throttling.js';
import { requestHeadSchema, workerRequestSchema } from './worker-protocol.js';
import type { WorkerRequest, WorkerResponse } from './worker-protocol.js';
import type { SafetyEngine } from './engine.js';

process.title = 'OpenChamber Safety Model';
optOutOfPowerThrottling();

let loaded: { modelDir: string; engine: Promise<SafetyEngine> } | null = null;
let turn: Promise<void> = Promise.resolve();

const respond = (message: WorkerResponse) => {
  if (!process.connected || !process.send) return;
  try {
    process.send(message, () => undefined);
  } catch {
    process.disconnect();
  }
};

const engineFor = (modelDir: string) => {
  if (loaded?.modelDir === modelDir) return loaded.engine;
  const previous = loaded?.engine;
  const engine = (async () => {
    await previous?.then((old) => old.close(), () => undefined);
    const { createSafetyEngine } = await import('./engine.js');
    return createSafetyEngine(modelDir);
  })();
  loaded = { modelDir, engine };
  engine.catch(() => {
    if (loaded?.engine === engine) loaded = null;
  });
  return engine;
};

const answer = async ({ requestId, modelDir, deadline, action }: WorkerRequest) => {
  if (Date.now() >= deadline) return respond({ requestId, ok: false, error: 'The safety model request waited past its deadline' });
  try {
    const engine = await engineFor(modelDir);
    respond({ requestId, ok: true, result: await engine.judge(action) });
  } catch (error) {
    respond({ requestId, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};

process.on('message', (raw) => {
  const request = workerRequestSchema.safeParse(raw);
  if (!request.success) {
    const { requestId } = requestHeadSchema.parse(raw);
    if (requestId) respond({ requestId, ok: false, error: 'Malformed safety model request' });
    return;
  }
  turn = turn.then(() => answer(request.data));
});

process.on('disconnect', () => process.exit(0));
