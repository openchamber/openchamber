import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import { createDictationService } from './service.js';
import { getLocalSttModelSpec } from './local/model-catalog.js';
import { getCrispRuntimeExecutable } from './local/crisp-runtime.js';

async function installModel(modelsDir, modelId) {
  const spec = getLocalSttModelSpec(modelId);
  const dir = path.join(modelsDir, spec.extractedDir);
  await mkdir(dir, { recursive: true });
  for (const file of spec.requiredFiles) {
    await writeFile(path.join(dir, file), 'x');
  }
}

describe('dictation model choice', () => {
  let modelsDir;
  let service;
  let crisp;
  let releaseLease;

  beforeEach(async () => {
    modelsDir = await mkdtemp(path.join(os.tmpdir(), 'oc-dictation-'));
    releaseLease = vi.fn();
    crisp = {
      ensureStarted: vi.fn(async () => ({ baseURL: 'http://127.0.0.1:18080/v1', release: releaseLease })),
      close: vi.fn(),
    };
    service = createDictationService({ modelsDir, crispServer: crisp });
  });

  afterEach(async () => {
    service.shutdown();
    await rm(modelsDir, { recursive: true, force: true });
  });

  const activeModel = async (localModel) => (await service.getStatus({ provider: 'local', localModel })).activeModel;

  it('uses Parakeet Ultra Q8_0 when nobody picked a model', async () => {
    expect(await activeModel('')).toBe('parakeet-ultra-q8_0');
  });

  it('keeps the int8 Ultra build for someone who picked nothing until Q8_0 is installed', async () => {
    await installModel(modelsDir, 'parakeet-ultra-int8');
    expect(await activeModel('')).toBe('parakeet-ultra-int8');
    await installModel(modelsDir, 'parakeet-ultra-q8_0');
    expect(await activeModel('')).toBe('parakeet-ultra-q8_0');
  });

  it('keeps Parakeet v3 for someone who picked it', async () => {
    await installModel(modelsDir, 'parakeet-tdt-0.6b-v3-int8');
    await installModel(modelsDir, 'parakeet-ultra-q8_0');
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

  it('routes the Q8_0 model through the CrispASR server', async () => {
    await installModel(modelsDir, 'parakeet-ultra-q8_0');
    const executable = getCrispRuntimeExecutable(modelsDir);
    await mkdir(path.dirname(executable), { recursive: true });
    await writeFile(executable, 'x');

    const result = await service.createSttSession({ provider: 'local', localModel: 'parakeet-ultra-q8_0' });
    expect(result.session).toBeDefined();
    expect(crisp.ensureStarted).toHaveBeenCalledWith('parakeet-ultra-q8_0');

    result.session.close();
    expect(releaseLease).toHaveBeenCalledTimes(1);
  });
});
