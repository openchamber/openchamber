import fs from 'node:fs/promises';
import path from 'node:path';
import { transformWithEsbuild } from 'vite';

export async function compactWebServer(serverRoot) {
  for (const file of await fs.readdir(serverRoot, { recursive: true })) {
    if (!file.endsWith('.js') || file.split(path.sep)[0] === 'built-in-extensions') continue;
    const filename = path.join(serverRoot, file);
    const mapFilename = `${filename}.map`;
    const [source, sourceMap] = await Promise.all([
      fs.readFile(filename, 'utf8'),
      fs.readFile(mapFilename, 'utf8').catch((error) => (error?.code === 'ENOENT' ? null : Promise.reject(error))),
    ]);
    const { code, map } = await transformWithEsbuild(source, filename, {
      loader: 'js',
      target: 'node24',
      charset: 'ascii',
      minifyWhitespace: true,
      sourcemap: 'external',
    }, sourceMap === null ? undefined : JSON.parse(sourceMap));
    await fs.writeFile(mapFilename, JSON.stringify(map));
    await fs.writeFile(filename, `${code}//# sourceMappingURL=${path.basename(mapFilename)}\n`);
  }
}
