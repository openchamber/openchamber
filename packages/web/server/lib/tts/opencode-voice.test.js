import { createServer } from 'node:http';
import { once } from 'node:events';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { configureOpenCodeCredentials } from '../opencode/auth.js';
import { configureOpenCodeRuntimeProviders } from '../small-model/client.js';
import { createDictationService } from '../dictation/service.js';
import { registerTtsRoutes } from './routes.js';

const MP3 = Buffer.from([0xff, 0xfb, 0x90, 0x64, 1, 2, 3, 4]);
const model = (providerID, id, type, extra = {}) => ({ providerID, id, modelID: id, name: id, type, enabled: true, ...extra });

describe('OpenCode voice models', () => {
  let openCode;
  let app;
  let state;

  beforeEach(async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '');
    state = {
      version: '2.6.0',
      requests: [],
      models: [
        model('openai', 'gpt-4o-mini-tts', 'speech'),
        model('openai', 'gpt-4o-transcribe', 'transcription'),
        model('eleven', 'eleven_v3', 'speech'),
        model('openai', 'hidden-tts', 'speech', { enabled: false }),
      ],
      generate: (_path, _body, res) => { res.writeHead(200, { 'content-type': 'audio/mpeg' }).end(MP3); },
    };
    openCode = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { pathname } = new URL(req.url, 'http://localhost');
      const json = (body, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (pathname === '/api/info') return json({ version: state.version });
      if (pathname === '/api/plugin') return json({ data: [{ id: 'one' }] });
      if (pathname === '/api/model') return json({ data: state.models });
      if (pathname === '/api/provider') return json({ data: [{ id: 'openai', name: 'OpenAI' }, { id: 'eleven', name: 'ElevenLabs' }] });
      const body = JSON.parse(Buffer.concat(chunks).toString());
      state.requests.push({ pathname, body, directory: req.headers['x-opencode-directory'] });
      return state.generate(pathname, body, res, json);
    });
    openCode.listen(0, '127.0.0.1');
    await once(openCode, 'listening');
    const origin = `http://127.0.0.1:${openCode.address().port}`;
    configureOpenCodeCredentials({ launchEnvironment: () => ({ OPENCODE_CONFIG_DIR: '/base-config' }) });
    configureOpenCodeRuntimeProviders({ buildOpenCodeUrl: () => `${origin}/`, getOpenCodeAuthHeaders: () => ({}), getDefaultDirectory: () => '/work' });
    app = express();
    app.use(express.json());
    registerTtsRoutes(app, { sayTTSCapability: Promise.resolve({ available: false, voices: [] }) });
  });

  afterEach(() => {
    configureOpenCodeCredentials(null);
    configureOpenCodeRuntimeProviders(null);
    openCode.close();
    openCode.closeAllConnections();
    vi.unstubAllEnvs();
  });

  const speak = (body) => request(app).post('/api/voice/opencode/speech')
    .send({ text: 'Hello', model: 'openai/gpt-4o-mini-tts', voice: 'nova', ...body });

  it('lists the enabled voice models by what they do, with the voices it knows', async () => {
    const { body } = await request(app).get('/api/voice/opencode/models');
    expect(body.status).toBe('ready');
    expect(body.speech.map(({ id, provider }) => [id, provider])).toEqual([
      ['eleven/eleven_v3', 'ElevenLabs'], ['openai/gpt-4o-mini-tts', 'OpenAI'],
    ]);
    expect(body.speech[0].voices).toEqual([]);
    expect(body.speech[1].voices).toContain('marin');
    expect(body.transcription.map(({ id }) => id)).toEqual(['openai/gpt-4o-transcribe']);
  });

  it('says an older OpenCode cannot do it, and answers an error when the list cannot be read', async () => {
    state.version = '2.5.1';
    expect((await request(app).get('/api/voice/opencode/models')).body).toEqual({ status: 'unsupported' });
    configureOpenCodeRuntimeProviders(null);
    expect((await request(app).get('/api/voice/opencode/models')).status).toBe(503);
  });

  it('speaks with the chosen model and voice from the catalog location', async () => {
    const response = await speak();
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toBe('audio/mpeg');
    expect(state.requests).toEqual([{
      pathname: '/api/experimental/generate/speech',
      directory: '%2Fbase-config',
      body: { model: { providerID: 'openai', id: 'gpt-4o-mini-tts' }, text: 'Hello', voice: 'nova', format: 'mp3' },
    }]);
  });

  it('asks for raw PCM when the model requires it and wraps the samples in WAV', async () => {
    state.generate = (_path, body, res, json) => (body.format === 'mp3'
      ? json({ _tag: 'InvalidRequestError', message: 'only accepts raw PCM as an explicit format' }, 400)
      : res.writeHead(200, { 'content-type': 'audio/mpeg' }).end(Buffer.alloc(480)));
    const response = await speak();
    expect(response.headers['content-type']).toBe('audio/wav');
    expect(response.body.toString('latin1', 0, 4)).toBe('RIFF');
    expect(response.body.readUInt32LE(24)).toBe(24_000);
    expect(state.requests[1].body).toEqual({ model: { providerID: 'openai', id: 'gpt-4o-mini-tts' }, text: 'Hello', voice: 'nova', format: 'pcm' });
  });

  it("passes on the provider's reason once, without a second billed request", async () => {
    state.generate = (_path, _body, _res, json) => json({ _tag: 'ProviderRequestError', providerID: 'openai', reason: 'rate_limit', message: 'You exceeded your quota' }, 502);
    const response = await speak();
    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'openai/gpt-4o-mini-tts: You exceeded your quota' });
    expect(state.requests).toHaveLength(1);
  });

  it('does not send speech to a server whose generation location is unknown', async () => {
    configureOpenCodeCredentials(null);
    expect((await request(app).get('/api/voice/opencode/models')).body).toEqual({ status: 'external' });
    expect((await speak()).status).toBe(409);
    expect(state.requests).toEqual([]);
  });

  it('asks for a model when none is chosen', async () => {
    expect((await speak({ model: '' })).status).toBe(400);
    expect(state.requests).toEqual([]);
  });

  it('sends nothing to a provider in enterprise mode', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    expect((await request(app).get('/api/voice/opencode/models')).body).toEqual({ status: 'enterprise' });
    expect((await speak()).status).toBe(403);
    const service = createDictationService({ modelsDir: '/tmp/oc-voice-test-models' });
    const result = await service.createSttSession({ provider: 'opencode', opencode: { model: 'openai/gpt-4o-transcribe' } });
    expect(result.session).toBeUndefined();
    expect(result.reasonCode).toBe('stt_not_configured');
    service.shutdown();
    expect(state.requests).toEqual([]);
  });

  it('transcribes a dictated segment as WAV with the language and prompt', async () => {
    state.generate = (_path, _body, _res, json) => json({ data: { text: ' привіт ' } });
    const service = createDictationService({ modelsDir: '/tmp/oc-voice-test-models' });
    const { session } = await service.createSttSession({
      provider: 'opencode', language: 'uk', opencode: { model: 'openai/gpt-4o-transcribe', prompt: 'OpenChamber' },
    });
    const transcript = once(session, 'transcript');
    session.appendPcm16(Buffer.alloc(3200, 1));
    session.commit();
    expect((await transcript)[0]).toMatchObject({ transcript: 'привіт', isFinal: true });
    const [{ pathname, body }] = state.requests;
    expect(pathname).toBe('/api/experimental/generate/transcription');
    expect(body).toMatchObject({ model: { providerID: 'openai', id: 'gpt-4o-transcribe' }, language: 'uk', prompt: 'OpenChamber', audio: { mime: 'audio/wav' } });
    expect(Buffer.from(body.audio.data, 'base64').toString('latin1', 0, 4)).toBe('RIFF');
    session.close();
    service.shutdown();
  });

  it('says the response was unreadable when OpenCode cannot decode a transcription', async () => {
    state.generate = (_path, _body, _res, json) => json({
      _tag: 'ProviderRequestError', providerID: 'openrouter', reason: 'provider', message: 'OpenAI Transcription sent an invalid stream event',
    }, 502);
    const service = createDictationService({ modelsDir: '/tmp/oc-voice-test-models' });
    const { session } = await service.createSttSession({ provider: 'opencode', opencode: { model: 'openrouter/openai/whisper-large-v3-turbo' } });
    const failure = once(session, 'error');
    session.appendPcm16(Buffer.alloc(3200, 1));
    session.commit();
    const [error] = await failure;
    expect(error).toMatchObject({
      status: 502,
      reasonCode: 'provider_response_unreadable',
      message: 'OpenCode could not read the response from openrouter/openai/whisper-large-v3-turbo. Try again, or pick another model in Settings > Voice.',
    });
    expect(state.requests).toHaveLength(1);
    session.close();
    service.shutdown();
  });

  it('answers the same reason when OpenCode cannot decode speech', async () => {
    state.generate = (_path, _body, _res, json) => json({ _tag: 'ProviderRequestError', providerID: 'openai', reason: 'provider', message: 'OpenAI Speech sent an invalid stream event' }, 502);
    const response = await speak();
    expect(response.status).toBe(502);
    expect(response.body).toEqual({
      error: 'OpenCode could not read the response from openai/gpt-4o-mini-tts. Try again, or pick another model in Settings > Voice.',
      reasonCode: 'provider_response_unreadable',
    });
  });
});
