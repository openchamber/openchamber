import { execFile } from 'node:child_process';
import { readFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import type { Application, Response } from '../shared/http-contracts.js';
import type { SayTtsCapability, SayVoice } from './capability-runtime.js';
import { ENTERPRISE_MODE_ERROR, isEnterpriseMode } from '../enterprise-mode.js';
import { normalizeCustomOpenAIBaseURL as base } from './base-url.js';
import { normalizeEndpointPath as endpoint } from './endpoint-path.js';
import { detectTextLanguage, languageOfLocale, pickVoiceForLanguage } from './language-detect.js';
import * as keys from './voice-keys.js';
import { approvedProviderKey, describeKeyProviders, findKeyProvider } from './provider-keys.js';
import { listCustomServerVoices } from './voices.js';
import { generateOpenCodeSpeech, OpenCodeVoiceError, readOpenCodeVoiceModels } from './opencode-voice.js';

const string = z.string().optional().catch(undefined);
const number = z.number().optional().catch(undefined);
const body = z.object({ text: string, voice: string, model: string, speed: number, instructions: string, apiKey: string,
  keyProvider: string, baseURL: z.unknown().optional(), endpointPath: z.unknown().optional(), keyId: string,
  rate: number, language: z.unknown().optional(), languageSample: string,
  languageVoices: z.array(z.object({ language: z.string(), voice: z.string() })).max(100).optional().catch(undefined),
}).catch({});
const query = z.object({ speechServer: string, baseURL: string }).catch({});
type SpeechRequest = { text: string; apiKey: string | undefined; baseURL: string | undefined; endpointPath: string | undefined };
const prepare = binding<(input: z.infer<typeof body>, normalize: typeof base, path: typeof endpoint, read: typeof keys.readVoiceKey) => SpeechRequest | { error: string }>('speech.route');
const select = binding<(language: string, voice: string, preference: string | undefined, voices: SayVoice[], locale: typeof languageOfLocale, pick: typeof pickVoiceForLanguage) => string>('speech.sayVoice');
const TEXT_REQUIRED = 'Text is required';
export function speechVoiceHeaderValue(voice: string) { return encodeURIComponent(voice); }
function send(res: Response, audio: { buffer: Buffer; contentType: string }) {
  res.setHeader('Content-Type', audio.contentType);
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Content-Length', audio.buffer.length);
  return res.send(audio.buffer);
}
const reason = (error: Parameters<typeof body.safeParse>[0], fallback: string) => error instanceof Error ? error.message : fallback;
const jsonRequired = (res: Response) => res.status(415).json({ error: 'Send the speech request as JSON' });
const keyState = () => ({ ...keys.describeVoiceKeys(), openaiCompatibleKeyId: keys.speechServerKeyId() });
export function registerTtsRoutes(app: Application, { sayTTSCapability }: { sayTTSCapability: Promise<SayTtsCapability> }) {
  app.get('/api/voice/keys', (_req, res) => res.json(keyState()));
  app.put('/api/voice/keys', express.json({ limit: '16kb' }), (req, res) => {
    try {
      keys.updateVoiceKeys(keys.voiceKeysPatchSchema.parse(req.body), query.parse(req.query).speechServer);
      res.json(keyState());
    } catch (error) { res.status(400).json({ error: reason(error, 'Invalid voice keys') }); }
  });
  app.get('/api/voice/key-providers', async (req, res) => {
    try { res.json({ providers: await describeKeyProviders(query.parse(req.query).baseURL) }); }
    catch (error) {
      console.warn('[voice] OpenCode providers are unreadable:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'The OpenCode providers could not be read' });
    }
  });
  app.get('/api/voice/opencode/models', async (_req, res) => {
    try { res.json(await readOpenCodeVoiceModels()); }
    catch (error) {
      console.warn('[voice] OpenCode voice models are unreadable:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'The OpenCode voice models could not be read' });
    }
  });
  app.post('/api/voice/opencode/speech', async (req, res) => {
    if (!req.is('application/json')) return jsonRequired(res);
    const { text, model, voice } = body.parse(req.body);
    if (!text?.trim()) return res.status(400).json({ error: TEXT_REQUIRED });
    const controller = new AbortController();
    res.once('close', () => controller.abort());
    try { return send(res, await generateOpenCodeSpeech({ model, voice, text: text.trim(), signal: controller.signal })); }
    catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof OpenCodeVoiceError) return res.status(error.status).json({ error: error.message, reasonCode: error.reasonCode });
      return res.status(500).json({ error: reason(error, 'Speech generation failed') });
    }
  });
  app.post(['/api/voice/token', '/api/text/summarize', '/api/stt/transcribe'], (_req, res) =>
    res.status(410).json({ error: 'This OpenChamber route has been retired' }));
  app.post('/api/tts/speak', async (req, res) => {
    if (!req.is('application/json')) return jsonRequired(res);
    const input = body.parse(req.body);
    try {
      const { voice = 'nova', model = 'gpt-4o-mini-tts', speed = 0.9, instructions } = input;
      let savedKey: Parameters<typeof keys.readVoiceKey>[0] | undefined;
      const params = prepare(input, base, endpoint, kind => { savedKey = kind; return undefined; });
      if ('error' in params && params.error !== TEXT_REQUIRED) return res.status(400).json(params);
      console.log('[TTS] Request received:', { voice, model, speed, textLength: input.text?.length, hasApiKey: !!input.apiKey, hasBaseURL: !!input.baseURL });
      if ('error' in params) return res.status(400).json(params);
      if (!params.baseURL && isEnterpriseMode()) return res.status(403).json({ error: ENTERPRISE_MODE_ERROR });
      const { ttsService } = await import('./index.js');
      const apiKey = savedKey ? keys.readVoiceKey(savedKey) : params.apiKey;
      const providerKey = apiKey === undefined ? await approvedProviderKey(input.keyProvider, params.baseURL) : undefined;
      if (!params.baseURL && !apiKey && !await ttsService.isAvailable()) {
        return res.status(503).json({ error: 'TTS service not available. Please configure OpenAI in OpenCode, provide an API key, or set a custom server URL in settings.' });
      }
      send(res, await ttsService.generateSpeechStream({ ...params, apiKey, voice, model, speed, instructions, providerKey }));
    } catch (error) {
      console.error('[TTS] Error:', error);
      if (!res.headersSent) res.status(500).json({ error: reason(error, 'TTS generation failed'),
        detail: { model: input.model, voice: input.voice, hasBaseURL: !!input.baseURL } });
    }
  });
  for (const approval of [false, true]) {
    app.post(approval ? '/api/tts/voices/approval' : '/api/tts/voices', async (req, res) => {
      if (!req.is('application/json')) return res.status(415).json({ error: approval ? 'Send the approval as JSON' : 'Send the voice list request as JSON' });
      const { baseURL, keyProvider, keyId = '' } = body.parse(req.body);
      const address = base(baseURL);
      if (!address.value) return res.status(address.code === 'enterprise_mode' ? 403 : 400).json({
        error: address.error ?? 'A custom server URL is required', code: address.code ?? 'invalid_base_url' });
      if (approval) {
        try {
          if (!keyProvider) return res.json({ approval: keys.approveSpeechServer(address.value, keyId) });
          const provider = await findKeyProvider(keyProvider);
          return res.json({ approval: provider ? keys.approveProviderServer(provider, address.value, keyId) : 'refused' });
        } catch (error) {
          console.error('[TTS] Could not store the speech server approval:', error);
          return res.status(500).json({ error: 'Could not store the approval' });
        }
      }
      const stored = keys.readSpeechServerKey(address.value);
      const providerKey = stored ? undefined : await approvedProviderKey(keyProvider, address.value);
      const answer = await listCustomServerVoices(address.value, { apiKey: stored?.approvedKey, providerKey });
      if (!answer.code) return res.json({ voices: answer.voices, keyId: stored?.keyId });
      const withheld = answer.code === 'rejected_key' && stored && stored.approvedKey === undefined;
      return res.status(502).json({ code: withheld ? 'key_not_sent' : answer.code, keyId: stored?.keyId });
    });
  }
  app.get('/api/tts/status', async (_req, res) => {
    try {
      const { ttsService, TTS_VOICES } = await import('./index.js');
      const enterpriseMode = isEnterpriseMode();
      res.json({ available: !enterpriseMode && await ttsService.isAvailable(), enterpriseMode, voices: [...TTS_VOICES] });
    } catch { res.status(500).json({ error: 'Failed to check TTS status' }); }
  });
  app.get('/api/tts/say/status', async (_req, res) => res.json(await sayTTSCapability));
  app.post('/api/tts/say/speak', async (req, res) => {
    if (!req.is('application/json')) return jsonRequired(res);
    const input = body.parse(req.body);
    if (!input.text?.trim()) return res.status(400).json({ error: TEXT_REQUIRED });
    if (process.platform !== 'darwin') return res.status(503).json({ error: 'macOS say command not available on this platform' });
    const file = join(tmpdir(), `say-${crypto.randomUUID()}.m4a`);
    try {
      let voice = input.voice?.trim() || 'Samantha';
      let language: string | undefined;
      if (input.language === 'auto') {
        const { voices } = await sayTTSCapability;
        language = detectTextLanguage(input.languageSample?.trim() ? input.languageSample.slice(0, 4000) : input.text).language;
        const preference = input.languageVoices?.find(item => item.language === language);
        voice = select(language, voice, preference?.voice, Array.isArray(voices) ? voices : [], languageOfLocale, pickVoiceForLanguage);
      }
      const rate = input.rate ?? 200;
      console.log('[TTS-Say] Generating speech:', { textLength: input.text.length, voice, rate });
      await promisify(execFile)('say', ['-v', voice, '-r', String(rate), '-o', file, '--data-format=aac', '--', input.text.trim()]);
      const audio = await readFile(file);
      res.setHeader('Content-Type', 'audio/mp4');
      res.setHeader('X-Speech-Voice', speechVoiceHeaderValue(voice));
      if (language) res.setHeader('X-Speech-Language', language);
      res.setHeader('Content-Length', audio.length);
      res.send(audio);
    } catch (error) {
      console.error('[TTS-Say] Error:', error);
      res.status(500).json({ error: reason(error, 'Say command failed') });
    }
    finally { void unlink(file).catch(() => undefined); }
  });
}
