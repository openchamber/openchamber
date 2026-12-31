import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type * as Models from '../../../contracts/lib/openchamber-sessions/requested-model.js';

export const EMPTY_SESSION_AUTO_ERROR = 'Auto cannot be selected for an empty session; provide a prompt or a specific model';
export const splitModel = binding<typeof Models.splitModel>('core.splitModel');
export const resolveRequestedModel: typeof Models.resolveRequestedModel = binding('core.requestedModel');
const validate = binding<(...args: [...Parameters<typeof Models.assertEmptySessionModel>, typeof OpenChamberControlError, string]) => void>('core.emptyModel');
export const assertEmptySessionModel: typeof Models.assertEmptySessionModel = (input, model) =>
  validate(input, model, OpenChamberControlError, EMPTY_SESSION_AUTO_ERROR);
