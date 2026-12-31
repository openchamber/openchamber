import { binding } from '../../native.js';
import { SpaceError } from './errors.js';
import { requireToolsKey } from './labels.js';
import type { ToolsFile, buildFillInput as Build } from '../../../contracts/lib/spaces/tools-filler.js';
export type { ToolsFile } from '../../../contracts/lib/spaces/tools-filler.js';

const checksums = {
  aarch64: '9041c73c99fdc5892cf128140beb354eca9231d502068cc36e6cb53a8e59ad14',
  x86_64: 'eadd9d27c134ab5ac1ffd4473b97a741407f3ea238288f03121fc4deddf90220',
};
const render = binding<(pins: string) => string>('isolated.filler');
export const fillerProgram = (pins: Readonly<typeof checksums> = checksums) => render(JSON.stringify(pins));
export const FILLER_PROGRAM = fillerProgram();
const describe = binding<(items: ToolsFile[], buffer: typeof Buffer, error: typeof SpaceError) =>
  { name: string; bytes: number }[]>('isolated.fillHeader');
export const buildFillInput: typeof Build = ({ key, packageJson, files = [] }) => {
  const entries = [{ name: 'package.json', bytes: Buffer.from(packageJson) }, ...files];
  const sizes = describe(entries, Buffer, SpaceError);
  const line = JSON.stringify({ key: requireToolsKey(key), files: sizes });
  return Buffer.concat([Buffer.from(line + '\n'), ...entries.map(item => item.bytes)]);
};
