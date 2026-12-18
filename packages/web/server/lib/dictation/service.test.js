import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import { createDictationService } from './service.js';
import { getLocalSttModelSpec } from './local/model-catalog.js';

async function installModel(modelsDir, modelId, dirName = getLocalSttModelSpec(modelId).extractedDir) {
  const spec = getLocalSttModelSpec(modelId);
  const dir = path.join(modelsDir, dirName);
  await mkdir(dir, { recursive: true });
  for (const file of spec.requiredFiles) {
    await writeFile(path.join(dir, file), 'x');
  }
}

describe('dictation model choice', () => {
  let modelsDir;
  let service;

  beforeEach(async () => {
    modelsDir = await mkdtemp(path.join(os.tmpdir(), 'oc-dictation-'));
    service = createDictationService({ modelsDir });
  });

  afterEach(async () => {
    service.shutdown();
    await rm(modelsDir, { recursive: true, force: true });
  });

  const activeModel = async (localModel) => (await service.getStatus({ provider: 'local', localModel })).activeModel;

  it('offers one Holos download while preserving installed Ukrainian Piper voices', async () => {
    const saved = 'piper-uk_UA-oleksa-high';
    await installModel(modelsDir, saved);
    const { ttsModels } = await service.getStatus();
    expect(ttsModels.filter(m => m.id.includes('-uk')).map(m => m.id)).toEqual(['holos-uk-v1', saved]);
    await service.deleteModel(saved);
    expect((await service.getStatus()).ttsModels.some(m => m.id === saved)).toBe(false);
  });

  it('uses Parakeet Ultra when nobody picked a model', async () => {
    expect(await activeModel('')).toBe('parakeet-ultra-int8');
  });

  it('keeps Parakeet v3 for someone who picked nothing until Ultra is installed', async () => {
    await installModel(modelsDir, 'parakeet-tdt-0.6b-v3-int8');
    expect(await activeModel('')).toBe('parakeet-tdt-0.6b-v3-int8');
    await installModel(modelsDir, 'parakeet-ultra-int8');
    expect(await activeModel('')).toBe('parakeet-ultra-int8');
  });

  it('keeps Parakeet v3 for someone who picked it', async () => {
    await installModel(modelsDir, 'parakeet-tdt-0.6b-v3-int8');
    await installModel(modelsDir, 'parakeet-ultra-int8');
    expect(await activeModel('parakeet-tdt-0.6b-v3-int8')).toBe('parakeet-tdt-0.6b-v3-int8');
  });

  it('keeps Parakeet v2 for someone who has it installed and picked nothing', async () => {
    await installModel(modelsDir, 'parakeet-tdt-0.6b-v2-int8');
    expect(await activeModel('')).toBe('parakeet-tdt-0.6b-v2-int8');
    expect(await activeModel('whisper-base-int8')).toBe('parakeet-tdt-0.6b-v2-int8');
  });

  it('uses the picked model even when v2 is installed', async () => {
    await installModel(modelsDir, 'parakeet-tdt-0.6b-v2-int8');
    expect(await activeModel('qwen3-asr-0.6b-int8')).toBe('qwen3-asr-0.6b-int8');
  });

  it('keeps dictating on the earlier Ultra build until the current one is installed', async () => {
    const [earlierBuild] = getLocalSttModelSpec('parakeet-ultra-int8').replacesDirs;
    await installModel(modelsDir, 'parakeet-ultra-int8', earlierBuild);
    const status = await service.getStatus({ provider: 'local', localModel: '' });
    expect(status.activeModel).toBe('parakeet-ultra-int8');
    expect(status.available).toBe(true);
  });
});

