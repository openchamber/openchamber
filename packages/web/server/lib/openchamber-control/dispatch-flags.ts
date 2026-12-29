import { isBoolean } from '../shared/guards.js';
import { OpenChamberControlError } from './error.js';
import type { ControlInput } from './contracts.js';

export const checkDispatchFlags = (action: string, input: ControlInput) => {
  for (const name of ['wait', 'returnResult', 'ownWork', 'lead', 'answerNow'] as const) {
    if (input[name] !== undefined && !isBoolean(input[name])) throw new OpenChamberControlError(`${name} must be a boolean`, 400);
  }
  if (input.answerNow === true && action !== 'session.send') throw new OpenChamberControlError('answerNow applies only to session.send', 400);
  if (input.lead !== true) return false;
  if (action !== 'session.create') {
    throw new OpenChamberControlError('lead applies only to session.create. Only the user turns an existing session into a lead, from its menu', 400);
  }
  if (input.ownWork === true) {
    throw new OpenChamberControlError('lead cannot be combined with ownWork: a lead is a session the user follows and talks to; create it without ownWork', 400);
  }
  return true;
};
