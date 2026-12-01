import fs from 'node:fs/promises';
import path from 'node:path';
import { parseAst, transformWithEsbuild } from 'vite';

const WEB_SERVER_PREFIX = '@openchamber/web/server/';
const RUNTIME = 'runtime.js';
const BUNDLED_RUNTIME = 'desktop.js';
const generatedChunk = /^desktop-[a-z0-9]+\.js(?:\.map)?$/i;
const nonAscii = /[^\x00-\x7f]/;
const asSpecifier = (file) => `./${file.split(path.sep).join('/')}`;

function* syntaxNodes(node) {
  if (!node?.type) return;
  yield node;
  for (const field of Object.values(node)) {
    for (const child of Array.isArray(field) ? field : [field]) {
      yield* syntaxNodes(child);
    }
  }
}

function preserveModuleUrl(source, relative) {
  if (!source.includes('import.meta')) return source;
  const references = [...syntaxNodes(parseAst(source))].filter((node) =>
    node.type === 'MemberExpression' && !node.computed && node.property.name === 'url'
    && node.object.type === 'MetaProperty' && node.object.meta.name === 'import');
  const replacement = `new URL(${JSON.stringify(asSpecifier(relative))}, import.meta.url).href`;
  for (const node of references.sort((left, right) => right.start - left.start)) {
    source = source.slice(0, node.start) + replacement + source.slice(node.end);
  }
  return source;
}

async function findExternalModules(serverRoot, desktopSources) {
  const scanner = new Bun.Transpiler({ loader: 'js' });
  const external = new Set();
  const preserve = async (file) => {
    if (external.has(file)) return;
    external.add(file);
    for (const { path: specifier } of scanner.scanImports(await fs.readFile(file, 'utf8'))) {
      if (specifier.startsWith('.') && specifier.endsWith('.js')) {
        await preserve(path.resolve(path.dirname(file), specifier));
      }
    }
  };

  for (const code of desktopSources) {
    for (const { path: specifier } of scanner.scanImports(code)) {
      if (!specifier.startsWith(WEB_SERVER_PREFIX)) continue;
      const relative = specifier.slice(WEB_SERVER_PREFIX.length);
      if (relative !== 'index.js') await preserve(path.resolve(serverRoot, relative));
    }
  }

  for (const file of await fs.readdir(path.join(serverRoot, 'lib'), { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    const filename = path.join(serverRoot, 'lib', file);
    const code = await fs.readFile(filename, 'utf8');
    if (!nonAscii.test(code)) continue;
    for (const node of syntaxNodes(parseAst(code))) {
      if ((node.regex || node.type === 'TaggedTemplateExpression') && nonAscii.test(code.slice(node.start, node.end))) {
        await preserve(filename);
        break;
      }
    }
  }
  return external;
}

export async function bundleWebServer(requestedRoot, desktopSources) {
  const serverRoot = await fs.realpath(requestedRoot);
  const entry = path.join(serverRoot, 'index.js');
  const entrySource = await fs.readFile(entry, 'utf8');
  const runtimeNames = new Set([`./${RUNTIME}`, `./${BUNDLED_RUNTIME}`]);
  const runtimeImports = [...syntaxNodes(parseAst(entrySource))].filter((node) =>
    node.type === 'ImportExpression' && runtimeNames.has(node.source.value));
  if (runtimeImports.length !== 1) throw new Error('Expected one embedded server runtime import');
  const priorChunks = (await fs.readdir(serverRoot)).filter((file) => generatedChunk.test(file));

  const external = await findExternalModules(serverRoot, desktopSources);
  if (external.has(path.join(serverRoot, RUNTIME))) {
    throw new Error('Electron cannot import the embedded server runtime outside the server entry.');
  }
  const result = await Bun.build({
    entrypoints: [path.join(serverRoot, RUNTIME)],
    outdir: serverRoot,
    target: 'node',
    format: 'esm',
    packages: 'external',
    splitting: true,
    sourcemap: 'external',
    minify: { syntax: true, whitespace: true },
    naming: { entry: BUNDLED_RUNTIME, chunk: 'desktop-[hash].js' },
    plugins: [{
      name: 'preserve-server-module-paths',
      setup(builder) {
        builder.onResolve({ filter: /^\.\.?\// }, ({ path: specifier, importer }) => {
          const resolved = path.resolve(path.dirname(importer), specifier);
          if (external.has(resolved)) return { path: asSpecifier(path.relative(serverRoot, resolved)), external: true };
        });
        builder.onLoad({ filter: /\.js$/ }, async ({ path: file }) => {
          const source = await fs.readFile(file, 'utf8');
          return { contents: preserveModuleUrl(source, path.relative(serverRoot, file)), loader: 'js' };
        });
      },
    }],
  });
  if (!result.success) throw new AggregateError(result.logs, 'Failed to bundle the desktop web server');

  for (const output of result.outputs) {
    if (!output.path.endsWith('.js')) continue;
    const source = await output.text();
    const mapFile = `${output.path}.map`;
    const inputMap = JSON.parse(await fs.readFile(mapFile, 'utf8'));
    const { code, map } = await transformWithEsbuild(source, output.path, {
      loader: 'js', target: 'node24', charset: 'ascii', minifyWhitespace: true, sourcemap: 'external',
    }, inputMap);
    await fs.writeFile(mapFile, JSON.stringify(map));
    await fs.writeFile(output.path, `${code}//# sourceMappingURL=${path.basename(mapFile)}\n`);
  }

  const outputs = new Set(result.outputs.map((output) => path.basename(output.path)));
  for (const file of priorChunks) {
    if (!outputs.has(file)) await fs.unlink(path.join(serverRoot, file));
  }

  const { start, end } = runtimeImports[0].source;
  await fs.writeFile(entry, `${entrySource.slice(0, start)}${JSON.stringify(`./${BUNDLED_RUNTIME}`)}${entrySource.slice(end)}`);
  console.log(`[electron] bundled embedded web server (${result.outputs.filter((output) => output.path.endsWith('.js')).length} chunks)`);
}
