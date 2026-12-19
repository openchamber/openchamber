import { assertOpenCodeVoiceAllowed, parseOpenCodeVoiceModel, transcribeWithOpenCode } from '../tts/opencode-voice.js';
import { BufferedTranscriptionSession } from './buffered-session.js';

export interface OpenCodeSessionConfig {
  model: string;
  language?: string | undefined;
  prompt?: string | undefined;
}

export class OpenCodeTranscriptionSession extends BufferedTranscriptionSession {
  private readonly config: OpenCodeSessionConfig;
  private readonly closed = new AbortController();

  constructor(config: OpenCodeSessionConfig) {
    super();
    this.config = config;
  }

  async connect() {
    assertOpenCodeVoiceAllowed();
    parseOpenCodeVoiceModel(this.config.model);
    this.connected = true;
  }

  protected transcribe(wav: Buffer) {
    return transcribeWithOpenCode({ ...this.config, wav, signal: this.closed.signal });
  }

  override close() {
    super.close();
    this.closed.abort();
  }
}
