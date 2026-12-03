import { OpenAICompatibleTranscriptionSession } from './openai-compatible-session.js';
import type { CrispServerLease } from './crisp-server.js';

export class CrispParakeetTranscriptionSession extends OpenAICompatibleTranscriptionSession {
  private releaseLease: (() => void) | null;

  constructor(lease: CrispServerLease) {
    super({
      baseURL: lease.baseURL,
      model: 'parakeet-ultra',
      apiKey: 'not-required',
    });
    this.releaseLease = lease.release;
  }

  override close() {
    super.close();
    const release = this.releaseLease;
    this.releaseLease = null;
    release?.();
  }
}
