export interface OpenCodeHealthFailure {
  class: string;
  detail: string;
}

export interface OpenCodeHealthResult {
  healthy: boolean;
  failure: OpenCodeHealthFailure | null;
}

export interface OpenCodeHealthProbeResult extends OpenCodeHealthResult {
  at: number;
}
