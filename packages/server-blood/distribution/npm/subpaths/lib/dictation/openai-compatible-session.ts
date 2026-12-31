import { BufferedTranscriptionSession } from './buffered-session.js';
import { normalizeCustomOpenAIBaseURL } from '../tts/base-url.js';
import { normalizeEndpointPath } from '../tts/endpoint-path.js';
import { transcribeAudio } from '../tts/stt.js';
import type { OpenAICompatibleSessionConfig } from '../../../contracts/lib/dictation/openai-compatible-session.js';
export type { OpenAICompatibleSessionConfig } from '../../../contracts/lib/dictation/openai-compatible-session.js';

export class OpenAICompatibleTranscriptionSession extends BufferedTranscriptionSession {
  config: OpenAICompatibleSessionConfig;
  endpointPath: string | undefined;
  constructor(config: OpenAICompatibleSessionConfig) { super(); this.config = config; }
  async connect() {
    const { baseURL, endpointPath, model } = this.config;
    if (!baseURL) throw new Error('Custom STT server URL is not configured');
    const url = normalizeCustomOpenAIBaseURL(baseURL);
    if (url.error) throw new Error(url.error);
    const path = normalizeEndpointPath(endpointPath);
    if (path.error) throw new Error(path.error);
    this.endpointPath = path.value;
    if (!model) throw new Error('STT model is not configured');
    this.connected = true;
  }
  protected async transcribe(audioBuffer: Buffer) {
    const { model, baseURL, apiKey } = this.config;
    const providerKey = await this.config.resolveProviderKey?.();
    return await transcribeAudio({ model, baseURL, apiKey, providerKey, audioBuffer, mimeType: 'audio/wav',
      endpointPath: this.endpointPath, language: this.config.language, prompt: this.config.prompt }) ?? '';
  }
}
