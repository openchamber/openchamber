import { binding } from '../../native.js';
import { normalizeRepositoryUrl } from '../projects/repository-identity.js';
import type * as Satellite from '../../../contracts/lib/node-self/satellite-url.js';

export const satelliteRemoteOf = binding<typeof Satellite.satelliteRemoteOf>('spaces.remoteFirst');
const parse = binding<(value: string, allowHttp: boolean, normalize: typeof normalizeRepositoryUrl) =>
  ReturnType<typeof Satellite.parseSatelliteUrl>>('spaces.remoteSatellite');
export const parseSatelliteUrl = (value: string, allowHttp = true) => parse(value, allowHttp, normalizeRepositoryUrl);
