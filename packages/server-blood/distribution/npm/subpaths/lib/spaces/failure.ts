import { hasProperties } from '../shared/object-guards.js';
import type * as Failure from '../../../contracts/lib/spaces/failure.js';

export const failureProperty: typeof Failure.failureProperty = (cause, key) => {
  const boxed: unknown = Object(cause);
  return hasProperties(boxed) ? boxed[key] : undefined;
};

export const requiredFailureProperty: typeof Failure.requiredFailureProperty = (cause, key) => {
  if (cause == null) throw new TypeError(`Cannot read properties of ${cause} (reading '${String(key)}')`);
  return failureProperty(cause, key);
};
