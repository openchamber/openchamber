import { join, resolve } from 'node:path';
import { findWebCheckoutRoot } from '../web-package-paths.js';
import { SpaceError } from './errors.js';
import type { packLocalTools as Pack } from '../../../contracts/lib/spaces/tools-pack.js';

const failure = (message: string) => new SpaceError('tools_pack_failed', message);
export const packLocalTools: typeof Pack = async ({
  runCommand, bunPath = 'bun', checkoutRoot = findWebCheckoutRoot(), outputDirectory,
}) => {
  if (!checkoutRoot) throw failure('Packing local tools requires an OpenChamber checkout.');
  const packages = join(checkoutRoot, 'packages');
  async function run(name: string, action: string, args: string[]) {
    const cwd = join(packages, name);
    const result = await runCommand(bunPath, args, { cwd, timeoutMs: 300_000 });
    if (result.code !== 0) {
      const reason = result.stderr.trim() || `exit code ${result.code}`;
      throw failure(`Could not ${action} the ${name} package in ${cwd}: ${reason}. Run "bun install" in the checkout, then try again.`);
    }
    return result.stdout;
  }
  async function pack(name: string) {
    const output = await run(name, 'pack', ['pm', 'pack', '--destination', outputDirectory, '--quiet']);
    const file = output.trim().split('\n').at(-1)?.trim();
    if (!file?.endsWith('.tgz')) throw failure(`bun did not say where it wrote the ${name} tarball`);
    return resolve(outputDirectory, file);
  }
  await run('sdk', 'build', ['run', 'build']);
  const sdkTarballPath = await pack('sdk');
  return { webTarballPath: await pack('web'), sdkTarballPath };
};
