import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const inventory = readFileSync(new URL('./server-cc3aa12a9.txt', import.meta.url), 'utf8').trim().split('\n');
if (inventory.length !== 1659 || new Set(inventory).size !== inventory.length) {
  throw new Error('Incomplete or duplicate server paths in the cc3aa12a9 baseline');
}

const shared = createRequire(new URL('../../../host-shared/package.json', import.meta.url));
const { API, SymbolFlags } = shared('typescript/sync');
const { createFileSystem } = shared('typescript/fs');

function exportsOf(files, declarations, resources) {
  if (!files.length) return new Map();
  const api = new API();
  try {
    const snapshot = api.createSnapshot({
      fileSystem: createFileSystem([...files, ...resources].map(file => [file, readFileSync(file, 'utf8')])),
      createPrograms: [{
        rootFiles: files,
        compilerOptions: { allowJs: !declarations, resolveJsonModule: true, noLib: true, types: [] },
      }],
    });
    const [program] = snapshot.operation.createdPrograms;
    const { checker } = snapshot.getProject(program.id);
    const [error] = program.getSyntacticDiagnostics();
    if (error) throw new Error(`Invalid server module: ${error.fileName} TS${error.code}`);
    const result = new Map();
    for (const file of files) {
      const source = program.getSourceFile(file);
      const module = checker.getSymbolAtLocation(source);
      if (!module) {
        result.set(file, []);
        continue;
      }
      const symbols = file.endsWith('.cjs')
        ? checker.getPropertiesOfType(checker.getTypeOfSymbol(module))
        : checker.getExportsOfModule(module);
      const resolved = symbols.filter(symbol => declarations || !(symbol.flags & SymbolFlags.Alias)
        || !checker.isUnknownSymbol(checker.getAliasedSymbol(symbol)));
      result.set(file, resolved.map(symbol => symbol.name).sort());
    }
    return result;
  } finally {
    api.close();
  }
}

function inspect(root) {
  const consumer = createRequire(join(resolve(root), 'consumer.cjs'));
  const server = join(dirname(consumer.resolve('@openchamber/web/package.json')), 'build/server');
  const paths = globSync('**/*', { cwd: server, exclude: ['**/*.map'] })
    .map(path => path.replaceAll('\\', '/')).sort();
  const modules = new Map();
  const resources = paths.filter(path => path.endsWith('.json')).map(path => join(server, path));
  for (const declarations of [false, true]) {
    const files = paths.filter(path => declarations ? path.endsWith('.d.ts') : /\.c?js$/.test(path));
    const names = exportsOf(files.map(path => join(server, path)), declarations, resources);
    for (const path of files) {
      if (!/^bundle-[0-9a-z]+\.js$/.test(path)) modules.set(path, names.get(join(server, path)));
    }
  }
  return { consumer, server, modules };
}

function digest(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function reference(root) {
  const { server, modules } = inspect(root);
  const resources = globSync('**/*', { cwd: server, withFileTypes: true })
    .filter(file => file.isFile() && !/\.(c?js|d\.ts|map)$/.test(file.name))
    .map(file => relative(server, join(file.parentPath, file.name)).replaceAll('\\', '/')).sort();
  for (const path of resources) modules.set(path, digest(join(server, path)));
  return [...modules].map(entry => JSON.stringify(entry)).join('\n');
}

export function missingSubpaths(root) {
  const entries = readFileSync(new URL('./exports-cc3aa12a9.jsonl', import.meta.url), 'utf8')
    .trim().split('\n').map(line => JSON.parse(line));
  const expected = new Map(entries);
  if (expected.size !== 1659 + 1686 + 11 || entries.length !== expected.size || inventory.some(path => !expected.has(path))) {
    throw new Error('Incomplete or duplicate cc3aa12a9 export inventory');
  }
  const { consumer, server, modules } = inspect(root);
  const missing = [];
  for (const [path, names] of expected) {
    let file;
    try {
      file = consumer.resolve(`@openchamber/web/server/${path}`);
    } catch (error) {
      if (!['MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(error.code)) throw error;
    }
    if (file !== join(server, path)) {
      missing.push(path);
    } else if (typeof names === 'string') {
      if (digest(file) !== names) missing.push(`${path} (content changed)`);
    } else {
      const actual = new Set(modules.get(path));
      for (const name of names) if (!actual.has(name)) missing.push(`${path}#${name}`);
    }
  }
  return missing;
}

if (import.meta.main && process.argv[2] === '--reference') {
  console.log(reference(process.argv[3]));
} else if (import.meta.main) {
  const missing = missingSubpaths(process.argv[2]);
  for (const path of missing) console.log(path);
  console.error(`${missing.length} missing paths, exports or changed resources in @openchamber/web`);
  if (missing.length) process.exitCode = 1;
}
