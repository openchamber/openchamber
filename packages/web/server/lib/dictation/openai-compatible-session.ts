import { transcribeAudio } from '../tts/stt.js';
import type { TranscribeAudioOptions } from '../tts/stt.js';
import { normalizeCustomOpenAIBaseURL } from '../tts/base-url.js';
import { normalizeEndpointPath } from '../tts/endpoint-path.js';
import { BufferedTranscriptionSession } from './buffered-session.js';

export interface OpenAICompatibleSessionConfig extends Pick<TranscribeAudioOptions, 'baseURL' | 'model' | 'apiKey' | 'language' | 'prompt' | 'endpointPath'> {
  baseURL: TranscribeAudioOptions['baseURL'];
  resolveProviderKey?: (() => Promise<string | undefined>) | undefined;
}

export class OpenAICompatibleTranscriptionSession extends BufferedTranscriptionSession {
  config: OpenAICompatibleSessionConfig;
  endpointPath: string | undefined;

  constructor(config: OpenAICompatibleSessionConfig) {
    super();
    this.config = config;
  }

  async connect() {
    if (!this.config.baseURL) {
      throw new Error('Custom STT server URL is not configured');
    }
    const url = normalizeCustomOpenAIBaseURL(this.config.baseURL);
    if (url.error) {
      throw new Error(url.error);
    }
    const endpointPath = normalizeEndpointPath(this.config.endpointPath);
    if (endpointPath.error) {
      throw new Error(endpointPath.error);
    }
    this.endpointPath = endpointPath.value;
    if (!this.config.model) {
      throw new Error('STT model is not configured');
    }
    this.connected = true;
  }

  protected async transcribe(wav: Buffer) {
    const text = await transcribeAudio({
      audioBuffer: wav,
      mimeType: 'audio/wav',
      model: this.config.model,
      baseURL: this.config.baseURL,
      apiKey: this.config.apiKey,
      providerKey: await this.config.resolveProviderKey?.(),
      language: this.config.language,
      prompt: this.config.prompt,
      endpointPath: this.endpointPath,
    });
    return text ?? '';
  }
}
