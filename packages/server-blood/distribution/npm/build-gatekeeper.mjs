import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function installGatekeeper(server) {
  const vectors = await readFile(new URL('../../server/place_vectors.go', import.meta.url), 'utf8');
  const declaration = /^const placeVectors = (".*")$/m.exec(vectors);
  if (!declaration) throw new Error('Missing space launch vectors');
  const { input } = JSON.parse(JSON.parse(declaration[1]));
  const spaces = join(server, 'lib/spaces');
  await mkdir(spaces, { recursive: true });
  await writeFile(join(spaces, 'gatekeeper-program.cjs'), input.program, { flag: 'wx' });
}
