import type { SafetyEngine } from './engine.js';
import { optOutOfPowerThrottling } from './power-throttling.js';
import { requestHeadSchema, workerRequestSchema, type WorkerRequest, type WorkerResponse } from './worker-protocol.js';

process.title = 'OpenChamber Safety Model';
optOutOfPowerThrottling();
let loaded: { modelDir: string; engine: Promise<SafetyEngine> } | undefined;
let turn = Promise.resolve();
function respond(message: WorkerResponse) {
  if (!process.connected) return;
  try { process.send?.(message, () => {}); } catch { process.disconnect(); }
}
async function open(modelDir: string, previous: Promise<SafetyEngine> | undefined) {
  await previous?.then(engine => engine.close(), () => {});
  const { createSafetyEngine } = await import('./engine.js');
  return createSafetyEngine(modelDir);
}
function engineFor(modelDir: string) {
  if (loaded?.modelDir === modelDir) return loaded.engine;
  const engine = open(modelDir, loaded?.engine);
  loaded = { modelDir, engine };
  engine.catch(() => { if (loaded?.engine === engine) loaded = undefined; });
  return engine;
}
async function answer({ requestId, modelDir, deadline, action }: WorkerRequest) {
  if (Date.now() >= deadline) return respond({ requestId, ok: false, error: 'The safety model request waited past its deadline' });
  try {
    const engine = await engineFor(modelDir);
    respond({ requestId, ok: true, result: await engine.judge(action) });
  } catch (error) {
    respond({ requestId, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}
process.on('message', raw => {
  const { data } = workerRequestSchema.safeParse(raw);
  if (data) { turn = turn.then(() => answer(data)); return; }
  const { requestId } = requestHeadSchema.parse(raw);
  if (requestId) respond({ requestId, ok: false, error: 'Malformed safety model request' });
});
process.on('disconnect', () => process.exit(0));
