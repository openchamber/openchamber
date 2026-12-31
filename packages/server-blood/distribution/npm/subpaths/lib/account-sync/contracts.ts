interface FailureDetails {
  retryAfterMs?: number | null;
  currentVersion?: number | null;
}

export class SyncTransportError extends Error {
  readonly retryAfterMs: number | null;
  readonly currentVersion: number | null;

  constructor(readonly code: string, readonly status: number, message: string, details: FailureDetails = {}) {
    super(message);
    this.name = 'SyncTransportError';
    this.retryAfterMs = details.retryAfterMs ?? null;
    this.currentVersion = details.currentVersion ?? null;
  }
}
