import { binding } from '../../native.js';
import { isStartConfig } from '../../isolated-start.js';
import { SpaceError } from './errors.js';
import * as layout from './layout.js';
import * as labels from './labels.js';
import { FILLER_PROGRAM } from './tools-filler.js';
import { TOOLS_STAGING_PATH } from './tools.js';
import type * as Docker from '../../../contracts/lib/spaces/hardening.js';
export type { HardeningViolation } from '../../../contracts/lib/spaces/hardening.js';

export const HOST_NAME = 'host.docker.internal';
export const TOOLS_MARKER_MISSING_EXIT_CODE = 42;
const limit = binding<(value: number | undefined, ctor: typeof SpaceError) => number>('isolated.memoryLimit');
export const requireMemoryBytes: typeof Docker.requireMemoryBytes = value => limit(value, SpaceError);
type CreateOptions = Parameters<
  | typeof Docker.buildSpaceNetworkArgs | typeof Docker.buildGatekeeperNetworkArgs | typeof Docker.buildGatekeeperCreateArgs
  | typeof Docker.buildSpaceCreateArgs | typeof Docker.buildVolumeOwnershipRunArgs | typeof Docker.buildToolsFillRunArgs
  | typeof Docker.buildToolsCheckRunArgs>[0];
type InspectOptions = Parameters<typeof Docker.findHardeningViolations | typeof Docker.findGatekeeperHardeningViolations>[0];
const args = binding<(kind: string, options: CreateOptions, paths: typeof layout, ctor: typeof SpaceError, program?: string, staging?: string) =>
  string[]>('isolated.containerArgs');
const inspect = binding<(options: InspectOptions, gate: boolean, paths: typeof layout, names: typeof labels, start: typeof isStartConfig) =>
  Docker.HardeningViolation[]>('isolated.inspect');
export const buildSpaceNetworkArgs: typeof Docker.buildSpaceNetworkArgs = value => args('inner', value, layout, SpaceError);
export const buildGatekeeperNetworkArgs: typeof Docker.buildGatekeeperNetworkArgs = value => args('outer', value, layout, SpaceError);
export const buildGatekeeperCreateArgs: typeof Docker.buildGatekeeperCreateArgs = value => args('gate', value, layout, SpaceError);
export const buildSpaceCreateArgs: typeof Docker.buildSpaceCreateArgs = value => args('space', value, layout, SpaceError);
export const buildVolumeOwnershipRunArgs: typeof Docker.buildVolumeOwnershipRunArgs = value => args('owner', value, layout, SpaceError);
export const buildToolsFillRunArgs: typeof Docker.buildToolsFillRunArgs = value =>
  args('fill', value, layout, SpaceError, FILLER_PROGRAM, TOOLS_STAGING_PATH);
export const buildToolsCheckRunArgs: typeof Docker.buildToolsCheckRunArgs = value => args('check', value, layout, SpaceError);
export const findHardeningViolations: typeof Docker.findHardeningViolations = value => inspect(value, false, layout, labels, isStartConfig);
export const findGatekeeperHardeningViolations: typeof Docker.findGatekeeperHardeningViolations = value =>
  inspect(value, true, layout, labels, isStartConfig);
