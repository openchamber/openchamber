import express from 'express';
import { z } from 'zod';

import type { Application } from '../shared/http-contracts.js';
import type { SayTtsCapability } from './capability-runtime.js';
import { normalizeCustomOpenAIBaseURL } from './base-url.js';
import { normalizeEndpointPath } from './endpoint-path.js';

import { detectTextLanguage, languageOfLocale, pickVoiceForLanguage } from './language-detect.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { approveProviderServer, approveSpeechServer, describeVoiceKeys, readSpeechServerKey, readVoiceKey, speechServerKeyId, updateVoiceKeys, voiceKeysPatchSchema } from './voice-keys.js';
import { approvedProviderKey, describeKeyProviders, findKeyProvider } from './provider-keys.js';
import { listCustomServerVoices } from './voices.js';
import { generateOpenCodeSpeech, OpenCodeVoiceError, readOpenCodeVoiceModels } from './opencode-voice.js';

const optionalText = z.string().optional().catch(undefined);
const optionalNumber = z.number().optional().catch(undefined);

const speakBodySchema = z.object({
  text: optionalText,
  voice: optionalText,
  model: optionalText,
  speed: optionalNumber,
  instructions: optionalText,
  apiKey: optionalText,
  keyProvider: optionalText,
  baseURL: z.unknown().optional(),
  endpointPath: z.unknown().optional(),
}).catch({});

const openCodeSpeechBodySchema = z.object({
  text: optionalText,
  model: optionalText,
  voice: optionalText,
}).catch({});

const sayBodySchema = z.object({
  text: optionalText,
  voice: optionalText,
  rate: optionalNumber,
  language: z.unknown().optional(),
  languageSample: optionalText,
  languageVoices: z.array(z.object({ language: z.string(), voice: z.string() })).max(100).optional().catch(undefined),
}).catch({});

const voicesBodySchema = z.object({
  baseURL: z.unknown().optional(),
  keyProvider: optionalText,
}).catch({});

const voicesApprovalBodySchema = z.object({
  baseURL: z.unknown().optional(),
  keyId: optionalText,
  keyProvider: optionalText,
}).catch({});

const voiceKeysQuerySchema = z.object({ speechServer: optionalText }).catch({});

const keyProvidersQuerySchema = z.object({ baseURL: optionalText }).catch({});

const checkVoicesBaseURL = (baseURL: z.infer<typeof voicesBodySchema>['baseURL']) => {
  const base = normalizeCustomOpenAIBaseURL(baseURL);
  if (base.value) return { value: base.value };
  return {
    status: base.code === 'enterprise_mode' ? 403 : 400,
    error: base.error ?? 'A custom server URL is required',
    code: base.code ?? 'invalid_base_url',
  };
};

const bodyOf = <Body>(body: Body) => body || {};

export function speechVoiceHeaderValue(voice: string) {
  return encodeURIComponent(voice);
}

export function registerTtsRoutes(app: Application, { sayTTSCapability }: { sayTTSCapability: Promise<SayTtsCapability> }) {
  let ttsModulePromise: Promise<typeof import('./index.js')> | null = null;
  const getTtsModule = async () => {
    if (!ttsModulePromise) {
      ttsModulePromise = import('./index.js');
    }
    return ttsModulePromise;
  };

  app.get('/api/voice/keys', (_req, res) => {
    res.json({ ...describeVoiceKeys(), openaiCompatibleKeyId: speechServerKeyId() });
  });

  app.put('/api/voice/keys', express.json({ limit: '16kb' }), (req, res) => {
    try {
      const state = updateVoiceKeys(voiceKeysPatchSchema.parse(req.body), voiceKeysQuerySchema.parse(req.query).speechServer);
      res.json({ ...state, openaiCompatibleKeyId: speechServerKeyId() });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid voice keys' });
    }
  });

  app.get('/api/voice/key-providers', async (req, res) => {
    try {
      res.json({ providers: await describeKeyProviders(keyProvidersQuerySchema.parse(req.query).baseURL) });
    } catch (error) {
      console.warn('[voice] OpenCode providers are unreadable:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'The OpenCode providers could not be read' });
    }
  });

  app.get('/api/voice/opencode/models', async (_req, res) => {
    try {
      res.json(await readOpenCodeVoiceModels());
    } catch (error) {
      console.warn('[voice] OpenCode voice models are unreadable:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'The OpenCode voice models could not be read' });
    }
  });

  app.post('/api/voice/opencode/speech', async (req, res) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'Send the speech request as JSON' });
    }
    const { text, model, voice } = openCodeSpeechBodySchema.parse(bodyOf(req.body));
    if (!text?.trim()) return res.status(400).json({ error: 'Text is required' });
    const left = new AbortController();
    res.once('close', () => left.abort());
    try {
      const { buffer, contentType } = await generateOpenCodeSpeech({ model, text: text.trim(), voice, signal: left.signal });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Length', buffer.length);
      return res.send(buffer);
    } catch (error) {
      if (left.signal.aborted) return undefined;
      if (error instanceof OpenCodeVoiceError) {
        return res.status(error.status).json({ error: error.message, reasonCode: error.reasonCode });
      }
      return res.status(500).json({ error: error instanceof Error ? error.message : 'Speech generation failed' });
    }
  });

  app.post(['/api/voice/token', '/api/text/summarize', '/api/stt/transcribe'], (_req, res) =>
    res.status(410).json({ error: 'This OpenChamber route has been retired' }));

  app.post('/api/tts/speak', async (req, res) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'Send the speech request as JSON' });
    }
    try {
      const { text, voice = 'nova', model = 'gpt-4o-mini-tts', speed = 0.9, instructions, apiKey, keyProvider, baseURL, endpointPath } = speakBodySchema.parse(bodyOf(req.body));

      const normalizedBaseURLResult = normalizeCustomOpenAIBaseURL(baseURL);
      if (normalizedBaseURLResult.error) {
        return res.status(400).json({ error: normalizedBaseURLResult.error });
      }
      const normalizedBaseURL = normalizedBaseURLResult.value;

      const endpointPathResult = normalizeEndpointPath(endpointPath);
      if (endpointPathResult.error) {
        return res.status(400).json({ error: endpointPathResult.error });
      }
      const normalizedEndpointPath = endpointPathResult.value;
      if (normalizedEndpointPath && !normalizedBaseURL) {
        return res.status(400).json({ error: 'A custom endpoint path needs a custom server URL' });
      }

      console.log('[TTS] Request received:', { voice, model, speed, textLength: text?.length, hasApiKey: !!apiKey, hasBaseURL: !!baseURL });

      if (!text || !text.trim()) {
        return res.status(400).json({ error: 'Text is required' });
      }

      if (isEnterpriseMode() && !normalizedBaseURL) {
        return res.status(403).json({ error: ENTERPRISE_MODE_ERROR });
      }

      const { ttsService } = await getTtsModule();

      const hasCustomBaseURL = normalizedBaseURL !== undefined && normalizedBaseURL.length > 0;
      const requestKey = apiKey?.trim() ? apiKey.trim() : undefined;
      const typedKey = requestKey ?? readVoiceKey(hasCustomBaseURL ? 'openaiCompatible' : 'openai');
      const providerKey = typedKey === undefined ? await approvedProviderKey(keyProvider, normalizedBaseURL) : undefined;

      if (!hasCustomBaseURL && !typedKey && !(await ttsService.isAvailable())) {
        return res.status(503).json({ 
          error: 'TTS service not available. Please configure OpenAI in OpenCode, provide an API key, or set a custom server URL in settings.' 
        });
      }

      const textToSpeak = text.trim();

      const result = await ttsService.generateSpeechStream({
        text: textToSpeak,
        voice,
        model,
        speed,
        instructions,
        apiKey: typedKey,
        providerKey,
        baseURL: hasCustomBaseURL ? normalizedBaseURL : undefined,
        endpointPath: hasCustomBaseURL ? normalizedEndpointPath : undefined,
      });

      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Content-Length', result.buffer.length);
      res.send(result.buffer);
    } catch (error) {
      console.error('[TTS] Error:', error);
      if (!res.headersSent) {
        const detail = speakBodySchema.parse(bodyOf(req.body));
        res.status(500).json({
          error: error instanceof Error ? error.message : 'TTS generation failed',
          detail: { model: detail.model, voice: detail.voice, hasBaseURL: !!detail.baseURL },
        });
      }
    }
  });

  app.post('/api/tts/voices', async (req, res) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'Send the voice list request as JSON' });
    }
    const { baseURL, keyProvider } = voicesBodySchema.parse(bodyOf(req.body));
    const base = checkVoicesBaseURL(baseURL);
    if (!base.value) return res.status(base.status).json({ error: base.error, code: base.code });
    const typed = readSpeechServerKey(base.value);
    const providerKey = typed === null ? await approvedProviderKey(keyProvider, base.value) : undefined;
    const result = await listCustomServerVoices(base.value, { apiKey: typed?.approvedKey, providerKey });
    if (result.code) {
      const keyWithheld = result.code === 'rejected_key' && typed !== null && typed.approvedKey === undefined;
      return res.status(502).json({ code: keyWithheld ? 'key_not_sent' : result.code, keyId: typed?.keyId });
    }
    return res.json({ voices: result.voices, keyId: typed?.keyId });
  });

  app.post('/api/tts/voices/approval', async (req, res) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'Send the approval as JSON' });
    }
    const { baseURL, keyId, keyProvider } = voicesApprovalBodySchema.parse(bodyOf(req.body));
    const base = checkVoicesBaseURL(baseURL);
    if (!base.value) return res.status(base.status).json({ error: base.error, code: base.code });
    try {
      if (!keyProvider) return res.json({ approval: approveSpeechServer(base.value, keyId ?? '') });
      const provider = await findKeyProvider(keyProvider);
      return res.json({ approval: provider ? approveProviderServer(provider, base.value, keyId ?? '') : 'refused' });
    } catch (error) {
      console.error('[TTS] Could not store the speech server approval:', error);
      return res.status(500).json({ error: 'Could not store the approval' });
    }
  });

  app.get('/api/tts/status', async (_req, res) => {
    try {
      const { ttsService } = await getTtsModule();
      const enterpriseMode = isEnterpriseMode();
      res.json({
        available: !enterpriseMode && await ttsService.isAvailable(),
        enterpriseMode,
        voices: [
          'alloy', 'ash', 'ballad', 'coral', 'echo', 'fable',
          'nova', 'onyx', 'sage', 'shimmer', 'verse', 'marin', 'cedar'
        ]
      });
    } catch {
      res.status(500).json({ error: 'Failed to check TTS status' });
    }
  });

  app.get('/api/tts/say/status', async (_req, res) => {
    res.json(await sayTTSCapability);
  });

  app.post('/api/tts/say/speak', async (req, res) => {
    if (!req.is('application/json')) {
      return res.status(415).json({ error: 'Send the speech request as JSON' });
    }
    try {
      const { text, rate = 200, language, languageSample, languageVoices, voice: requestedVoice } = sayBodySchema.parse(bodyOf(req.body));
      let voice = requestedVoice?.trim() ? requestedVoice.trim() : 'Samantha';

      if (!text || !text.trim()) {
        return res.status(400).json({ error: 'Text is required' });
      }

      if (process.platform !== 'darwin') {
        return res.status(503).json({ error: 'macOS say command not available on this platform' });
      }

      let resolvedLanguage: string | null = null;
      if (language === 'auto') {
        const capability = await sayTTSCapability;
        const voices = Array.isArray(capability?.voices) ? capability.voices : [];
        const sample = languageSample?.trim() ? languageSample.slice(0, 4000) : text;
        resolvedLanguage = detectTextLanguage(sample).language;
        const preference = languageVoices?.find(item => item.language === resolvedLanguage);
        if (preference && voices.some(entry => entry.name === preference.voice && languageOfLocale(entry.locale) === resolvedLanguage)) {
          voice = preference.voice;
        }
        const chosen = voices.find((entry) => entry.name === voice);
        if (languageOfLocale(chosen?.locale) !== resolvedLanguage) {
          const match = pickVoiceForLanguage(resolvedLanguage, voices);
          if (match) voice = match;
        }
      }
      
      const { execFile } = await import('node:child_process');
      const { promisify } = await import('node:util');
      const fs = await import('node:fs');
      const os = await import('node:os');
      const path = await import('node:path');
      const execFileAsync = promisify(execFile);

      const tempFile = path.join(os.tmpdir(), `say-${crypto.randomUUID()}.m4a`);

      console.log('[TTS-Say] Generating speech:', { textLength: text.length, voice, rate });

      await execFileAsync('say', ['-v', voice, '-r', String(rate), '-o', tempFile, '--data-format=aac', '--', text.trim()]);

      const audioBuffer = await fs.promises.readFile(tempFile);

      fs.promises.unlink(tempFile).catch(() => {});

      res.setHeader('Content-Type', 'audio/mp4');
      res.setHeader('X-Speech-Voice', speechVoiceHeaderValue(voice));
      if (resolvedLanguage) res.setHeader('X-Speech-Language', resolvedLanguage);
      res.setHeader('Content-Length', audioBuffer.length);
      res.send(audioBuffer);
    } catch (error) {
      console.error('[TTS-Say] Error:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Say command failed'
      });
    }
  });
}
