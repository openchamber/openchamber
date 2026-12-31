import { constants } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export async function installContracts(server) {
  const contracts = join(import.meta.dirname, 'contracts');
  for (const path of new Bun.Glob('**/*.d.ts').scanSync({ cwd: contracts })) {
    const destination = join(server, path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(contracts, path), destination, constants.COPYFILE_EXCL);
  }
}
