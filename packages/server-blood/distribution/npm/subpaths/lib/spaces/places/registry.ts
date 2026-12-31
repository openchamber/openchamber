import { binding } from '../../../native.js';
import type { createPlaceRegistry as create } from '../../../../contracts/lib/spaces/places/registry.js';

export const REQUIRED_PLACE_METHODS = [
  'check', 'create', 'list', 'exec', 'execArgv', 'connect', 'stop', 'start', 'remove', 'verify',
] as const;
type Registration = NonNullable<Parameters<typeof create>[0]>[number];
const registry = binding<<Place extends Registration>(methods: typeof REQUIRED_PLACE_METHODS, places: Place[]) =>
  ReturnType<typeof create<Place>>>('spaces.placeRegistry');
export function createPlaceRegistry<Place extends Registration>(initial: Place[] = []) {
  return registry(REQUIRED_PLACE_METHODS, initial);
}
