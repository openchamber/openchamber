import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function installWorkflow(server) {
  const file = new URL('../../integration/native-workflow-host/src/guest.blood', import.meta.url);
  const source = await readFile(file, 'utf8');
  const guest = /fn guest\(\) -> str \{ r###"([\s\S]*?)"### \}/.exec(source);
  if (!guest) throw new Error('Missing workflow guest program');
  const directory = join(server, 'lib/workflows');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'workflow-prelude.txt'), guest[1], { flag: 'wx' });
}
