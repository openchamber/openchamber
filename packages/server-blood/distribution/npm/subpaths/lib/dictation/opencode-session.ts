import { assertOpenCodeVoiceAllowed, parseOpenCodeVoiceModel, transcribeWithOpenCode } from '../tts/opencode-voice.js';
import { BufferedTranscriptionSession } from './buffered-session.js';
import type { OpenCodeSessionConfig } from '../../../contracts/lib/dictation/opencode-session.js';
export type { OpenCodeSessionConfig } from '../../../contracts/lib/dictation/opencode-session.js';

export class OpenCodeTranscriptionSession extends BufferedTranscriptionSession {
  private readonly config: OpenCodeSessionConfig;
  private readonly closed = new AbortController();
  constructor(config: OpenCodeSessionConfig) { super(); this.config = config; }
  async connect() {
    assertOpenCodeVoiceAllowed();
    parseOpenCodeVoiceModel(this.config.model);
    this.connected = true;
  }
  protected transcribe(wav: Buffer) { return transcribeWithOpenCode({ ...this.config, signal: this.closed.signal, wav }); }
  override close() { super.close(); this.closed.abort(); }
}
