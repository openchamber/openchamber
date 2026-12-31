export interface ControlErrorStash {
  ref: string;
  hash: string;
  message: string;
}

export interface ControlErrorDetails {
  partial?: unknown;
  partialAction?: unknown;
  sessionId?: unknown;
  directory?: unknown;
  goalConfigured?: unknown;
  code?: unknown;
  task?: unknown;
  busy?: 'queued' | 'running';
  stash?: ControlErrorStash;
}

export interface ControlErrorFields extends ControlErrorDetails {
  statusCode?: unknown;
  status?: unknown;
  message?: unknown;
  _tag?: unknown;
}

export function controlErrorFields(cause: unknown): ControlErrorFields | undefined {
  if (cause === undefined || cause === null) return undefined;
  return Object(cause);
}

export class OpenChamberControlError extends Error {
  statusCode: unknown;
  declare partial?: unknown;
  declare partialAction?: unknown;
  declare sessionId?: unknown;
  declare directory?: unknown;
  declare goalConfigured?: unknown;
  declare code?: unknown;
  declare task?: unknown;
  declare busy?: ControlErrorDetails['busy'];
  declare stash?: ControlErrorStash;

  constructor(message: unknown, statusCode: unknown = 500, details: ControlErrorDetails = {}) {
    super(message === undefined ? undefined : `${message}`);
    this.name = 'OpenChamberControlError';
    this.statusCode = statusCode;
    Object.assign(this, details);
  }
}

export function asControlError(cause: unknown, fallbackMessage: string, fallbackStatus = 500): OpenChamberControlError {
  if (cause instanceof OpenChamberControlError) return cause;
  const message = cause instanceof Error ? cause.message : fallbackMessage;
  const fields = controlErrorFields(cause);
  const status = Number(fields?.statusCode) || Number(fields?.status) || fallbackStatus;
  return new OpenChamberControlError(message || fallbackMessage, status, fields?.goalConfigured === true ? { goalConfigured: true } : {});
}
