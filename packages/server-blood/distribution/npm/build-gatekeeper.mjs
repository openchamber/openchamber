import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// The server starts spaces with this same program, so the package takes its copy.
export async function installGatekeeper(server) {
  const source = await readFile(new URL('../../server/space_programs.blood', import.meta.url), 'utf8');
  const program = /^priv fn space_gate_program\(\) -> str \{ r##"(.*?)"##/ms.exec(source)?.[1];
  if (!program) throw new Error('Missing space gatekeeper program');
  const spaces = join(server, 'lib/spaces');
  await mkdir(spaces, { recursive: true });
  await writeFile(join(spaces, 'gatekeeper-program.cjs'), program, { flag: 'wx' });
}
