import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import { createDictationService } from './service.js';
import { getLocalSttModelSpec } from './local/model-catalog.js';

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

  beforeEach(async () => {
    modelsDir = await mkdtemp(path.join(os.tmpdir(), 'oc-dictation-'));
    service = createDictationService({ modelsDir });
  });

  afterEach(async () => {
    service.shutdown();
    await rm(modelsDir, { recursive: true, force: true });
  });

  const activeModel = async (localModel) => (await service.getStatus({ provider: 'local', localModel })).activeModel;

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

  it('exposes Cohere Transcribe 2.0 Nano only when transcribe-cpp is available', async () => {
    const supported = createDictationService({ modelsDir, isTranscribeCppSupported: () => true });
    const unsupported = createDictationService({ modelsDir, isTranscribeCppSupported: () => false });
    try {
      const supportedStatus = await supported.getStatus({ provider: 'local', localModel: 'cohere-transcribe-2.0-nano-q4' });
      expect(supportedStatus.activeModel).toBe('cohere-transcribe-2.0-nano-q4');
      expect(supportedStatus.models.map((m) => m.id)).toContain('cohere-transcribe-2.0-nano-q4');

      const unsupportedStatus = await unsupported.getStatus({ provider: 'local', localModel: 'cohere-transcribe-2.0-nano-q4' });
      expect(unsupportedStatus.activeModel).toBe('parakeet-ultra-int8');
      expect(unsupportedStatus.models.map((m) => m.id)).not.toContain('cohere-transcribe-2.0-nano-q4');
      expect(await unsupported.requestModelDownload('cohere-transcribe-2.0-nano-q4')).toEqual({
        ok: false,
        error: 'Model is not supported on this platform',
      });
    } finally {
      supported.shutdown();
      unsupported.shutdown();
    }
  });
});
