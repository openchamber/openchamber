import { SpaceError } from '../errors.js';
import type * as Wire from '../../../../contracts/lib/spaces/places/docker-wire.js';
export type * from '../../../../contracts/lib/spaces/places/docker-wire.js';

function parse<T>(text: string): T {
  try { return JSON.parse(text); } catch {
    throw new SpaceError('docker_output_unreadable', 'Docker printed something that is not JSON');
  }
}
export const parseInspectOutput: typeof Wire.parseInspectOutput = text => parse(text);
export const parseDockerJson: typeof Wire.parseDockerJson = text => parse(text);
