import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';

import { createDictationService, preferredSpeaker, languageVoicesSchema } from './service.js';
import { vi } from 'vitest';
import { DictationWorkerClient } from './local/worker-client.js';
import { getLocalSttModelSpec } from './local/model-catalog.js';
import { createZonosEngine } from './local/zonos.js';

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

  it('rejects oversized ZONOS requests before starting the local runtime', async () => {
    const engine = createZonosEngine(modelsDir);
    try {
      await expect(engine.synthesize('x'.repeat(4001))).rejects.toThrow('4000 characters');
    } finally {
      engine.close();
    }
  });

  it('does not launch a ZONOS server after shutdown while the model check is pending', async () => {
    await installModel(modelsDir, 'zonos3-mini');
    const pending = service.synthesizeSpeech({ model: 'zonos3-mini', text: 'Ready.' });
    service.shutdown();
    await expect(pending).rejects.toThrow('Speech service is closed');
  });

  it('requires explicit ZONOS installation and exposes only the two pinned model files', async () => {
    const model = 'zonos3-mini';
    const result = await service.synthesizeSpeech({ model, text: 'Ready.' });
    expect(result).toMatchObject({ reasonCode: 'models_missing', retryable: false });
    const spec = getLocalSttModelSpec(model);
    expect([...spec.requiredFiles].sort()).toEqual(['ZONOS3-Mini-Q8_0.gguf', 'mmproj-ZONOS3-Mini-F32.gguf']);
    expect(spec.speakers[spec.defaultSpeakerByLanguage.en]).toBe('Savannah_en-American_F_1');
    expect(spec.speakers[spec.defaultSpeakerByLanguage.de]).toBe('Liesel_de_F_1');
  });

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

  it('hands over an installed model before the worker loads it and still recovers from corrupt files', async () => {
    const modelId = 'parakeet-ultra-int8';
    await installModel(modelsDir, modelId);
    let failLoad;
    const createSession = vi.spyOn(DictationWorkerClient.prototype, 'createSession')
      .mockReturnValue(new Promise((_, reject) => { failLoad = reject; }));
    try {
      const { session } = await service.createSttSession({ provider: 'local', localModel: modelId, localVocabulary: 'composer' });
      expect(createSession).toHaveBeenCalledWith(expect.objectContaining({ modelId, vocabulary: 'composer' }), expect.anything());
      const failure = new Promise((resolve) => session.on('error', resolve));
      failLoad(new Error('Protobuf parsing failed'));
      expect(await failure).toMatchObject({ retryable: true, reasonCode: 'model_corrupt' });
      expect((await service.getStatus({ provider: 'local', localModel: modelId })).available).toBe(false);
    } finally {
      createSession.mockRestore();
    }
  });

  it('loads the current build when the earlier one is replaced during loading', async () => {
    const modelId = 'parakeet-ultra-int8';
    const { extractedDir, replacesDirs: [earlierBuild] } = getLocalSttModelSpec(modelId);
    await installModel(modelsDir, modelId, earlierBuild);
    const download = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', download);
    const createSession = vi.spyOn(DictationWorkerClient.prototype, 'createSession')
      .mockImplementationOnce(async () => {
        await vi.waitFor(() => expect(download).toHaveBeenCalled());
        await installModel(modelsDir, modelId);
        throw new Error('files are gone');
      })
      .mockResolvedValueOnce({ sessionId: 's1', requiredSampleRate: 16000 });
    const commit = vi.spyOn(DictationWorkerClient.prototype, 'commitSession').mockReturnValue(undefined);
    try {
      const { session } = await service.createSttSession({ provider: 'local', localModel: modelId });
      session.commit();
      await vi.waitFor(() => expect(commit).toHaveBeenCalledWith('s1'));
      expect(createSession.mock.calls.map(([config]) => path.basename(config.modelDir))).toEqual([earlierBuild, extractedDir]);
      session.close();
    } finally {
      createSession.mockRestore();
      commit.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

