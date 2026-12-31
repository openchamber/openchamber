import { OpenChamberControlError } from './lib/openchamber-control/error.js';

export class SharingOffError extends OpenChamberControlError {
  readonly sent: boolean;
  constructor(sent: boolean) {
    super('Sharing pages is not available in enterprise mode without a relay the policy allows.', 403, { code: 'enterprise_mode' });
    this.sent = sent;
  }
}
