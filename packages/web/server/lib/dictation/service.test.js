import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import { createDictationService, preferredSpeaker, languageVoicesSchema } from './service.js';
import { vi } from 'vitest';
import { DictationWorkerClient } from './local/worker-client.js';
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

  it('applies only matching, available speakers in auto mode, including another speaker within one bank', async () => {
    const model = 'kokoro-v1_0';
    const languageVoices = [{ language: 'es', model, speakerId: 53 }, { language: 'en', model: 'qwen3-tts-0.6b', speakerId: 3 }];
    expect(preferredSpeaker([{ language: 'es', model, speakerId: 3 }], 'es')).toBeUndefined();
    expect(preferredSpeaker([{ language: 'en', model, speakerId: 54 }], 'en')).toBeUndefined();
    expect(languageVoicesSchema.safeParse([{ language: 'en', model, speakerId: -1 }]).success).toBe(false);
    const dir = path.join(modelsDir, model);
    for (const file of getLocalSttModelSpec(model).requiredFiles) {
      await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
      await writeFile(path.join(dir, file), 'x');
    }
    const speak = vi.spyOn(DictationWorkerClient.prototype, 'synthesizeSpeech').mockResolvedValue({ audio: Buffer.alloc(64), format: 'audio/wav' });
    try {
      const request = { text: '¿Quieres que abra el archivo?', model, speakerId: 3, languageVoices };
      await service.synthesizeSpeech({ ...request, language: 'auto' });
      expect(speak).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: model, speakerId: 53 }));
      await service.synthesizeSpeech(request);
      expect(speak).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: model, speakerId: 3 }));
      await service.synthesizeSpeech({ ...request, language: 'auto', languageSample: 'The file is ready.' });
      expect(speak).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: model, speakerId: 3 }));
    } finally {
      speak.mockRestore();
    }
  });

  it('never starts a restricted or optional download while reading a reply', async () => {
    expect((await service.requestModelDownload('supertonic-3')).ok).toBe(false);
    expect((await service.requestModelDownload('supertonic-3', 'wrong-version')).ok).toBe(false);
    for (const model of ['supertonic-3', 'qwen3-tts-0.6b', 'kokoro-v1_0']) {
      const result = await service.synthesizeSpeech({ text: 'Das ist ein guter Test für die Sprache.', language: 'auto', model });
      expect(result.reasonCode).toBe('models_missing');
    }
    const {ttsModels} = await service.getStatus();
    expect(ttsModels.some(m => m.downloading || m.id.startsWith('piper-'))).toBe(false);
    expect(ttsModels.find(m => m.id === 'kokoro-v1_0').speakers[3]).toBe('af_heart');
  });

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

