import type * as Inputs from '../../../contracts/lib/opencode/route-inputs.js';
import { isRecord } from '../shared/guards.js';

export const routeInputFields: typeof Inputs.routeInputFields = value => value ?? undefined;
export const optionalErrorFields: typeof Inputs.optionalErrorFields = value => value ?? undefined;
export const isConfigObject: typeof Inputs.isConfigObject = isRecord;
export const errorFields: typeof Inputs.errorFields = (value, property = 'message') => {
  const fields = optionalErrorFields(value);
  if (fields === undefined) throw new TypeError(`Cannot read properties of ${value} (reading '${property}')`);
  return fields;
};
