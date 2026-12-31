export const MAX_CARRIED_FILE_BYTES = 1024 * 1024;
export const MAX_CARRIED_TOTAL_BYTES = 8 * MAX_CARRIED_FILE_BYTES;
export class IntakeError extends Error {
  constructor(readonly code: string, message: string, readonly status = 409) {
    super(message);
  }
}
