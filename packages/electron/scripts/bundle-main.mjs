import fs from 'node:fs/promises';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { useDesktopBlood } from '../../../scripts/workspace-runtime.mjs';
import { bloodPlatform } from '../blood-platform.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const bloodIndex = process.argv.indexOf('--blood-ui');
const bloodRoot = bloodIndex < 0 ? process.env.OPENCHAMBER_DESKTOP_BLOOD_ROOT : path.resolve(process.argv[bloodIndex + 1]);
const outdir = bloodIndex >= 0 ? path.resolve(process.argv[bloodIndex + 2]) : path.join(root, 'dist-bundle');
if (bloodIndex < 0 && useDesktopBlood) {
  if (!bloodRoot || !path.isAbsolute(bloodRoot)) throw new Error('Set OPENCHAMBER_DESKTOP_BLOOD_ROOT to an unpacked Blood distribution');
  const { checkBloodResources } = await import('./blood-resources.mjs');
  await checkBloodResources(bloodRoot, JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')));
}
const updaterE2eBuild = process.env.OPENCHAMBER_UPDATER_E2E_BUILD === '1';

const buildOptions = {
  outdir,
  metafile: Boolean(bloodRoot),
  target: 'node',
  format: 'esm',
  external: [
    'electron',
    ...(bloodRoot ? [] : ['@openchamber/web', '@openchamber/web/*', 'bun-pty', 'node-pty', 'zod']),
    './main.mjs',
    './early-startup.mjs',
    './linux-window-blur-start.mjs',
    './service.mjs',
  ],
  plugins: bloodRoot ? [{
    name: 'native-desktop-server',
    setup(build) {
      build.onResolve({ filter: /^@openchamber\/web\/server\/index\.js$/ }, () => ({
        path: 'web-server', namespace: 'disabled',
      }));
      build.onLoad({ filter: /.*/, namespace: 'disabled' }, () => ({
        contents: `export function startWebUiServer() { throw new Error('This package requires the Blood server'); }`,
      }));
    },
  }] : [{
    name: 'workspace-server-singletons',
    setup(build) {
      build.onResolve({ filter: /^(?:\.\.\/)+host-shared\/lib\// }, ({ path: name }) => ({
        path: name.replace(/^(?:\.\.\/)+host-shared\//, '@openchamber/web/server/'),
        external: true,
      }));
    },
  }],
  minify: false,
  sourcemap: 'none',
  naming: '[name].mjs',
  define: {
    __OPENCHAMBER_UPDATER_E2E_BUILD__: updaterE2eBuild ? 'true' : 'false',
  },
};

const builds = await Promise.all([
  Bun.build({
    ...buildOptions,
    entrypoints: [
      path.join(root, 'entry.mjs'),
      path.join(root, 'main.mjs'),
      path.join(root, 'early-startup.mjs'),
      path.join(root, 'linux-window-blur-start.mjs'),
      path.join(root, 'server-service', 'agent.mjs'),
    ],
  }),
  Bun.build({ ...buildOptions, entrypoints: [path.join(root, 'server-service', 'service.mjs')] }),
]);

const failed = builds.find((build) => !build.success);
if (failed) {
  for (const msg of failed.logs) console.error(msg);
  process.exit(1);
}
const result = { outputs: builds.flatMap((build) => build.outputs) };

const { serverBuildHash } = await import('./server-build-hash.mjs');
const transpiler = new Bun.Transpiler({ loader: 'js' });
if (bloodRoot) {
  const web = path.resolve(root, '../web') + path.sep;
  for (const build of builds) {
    for (const input of Object.keys(build.metafile.inputs)) {
      if (path.resolve(input).startsWith(web)) throw new Error(`Blood desktop imported web source: ${input}`);
    }
  }
  for (const output of result.outputs) {
    for (const { path: specifier } of transpiler.scanImports(await output.text())) {
      if (specifier === 'electron' || isBuiltin(specifier)) continue;
      if (specifier.startsWith('./') && result.outputs.some((other) => other.path === path.resolve(outdir, specifier))) continue;
      throw new Error(`Unbundled Blood desktop dependency in ${output.path}: ${specifier}`);
    }
  }
  const { bloodCoreInput } = await import('./blood-resources.mjs');
  const { cli, bundle } = bloodCoreInput(root, bloodRoot);
  await fs.rm(path.join(outdir, 'server-build.json'), { force: true });
  const server = await serverBuildHash({
    roots: bundle ? [outdir, bundle] : [outdir],
    files: ['SHA256SUMS', 'ACCOUNT.sha256', 'data/SHA256SUMS', bloodPlatform().launcher]
      .map((file) => path.join(bloodRoot, file)).concat(cli ? [cli] : []),
  });
  await fs.writeFile(path.join(outdir, 'server-build.json'), `${JSON.stringify({ server })}\n`);
  process.exit(0);
}

const { toOneByteSource } = await import('../../web/scripts/one-byte-source.mjs');
for (const output of result.outputs) {
  const code = await output.text();
  const oneByte = toOneByteSource(code, transpiler);
  if (oneByte) await fs.writeFile(output.path, oneByte.code);
}

console.log(`[electron] main process bundled -> dist-bundle/{entry,main,early-startup,linux-window-blur-start,service}.mjs (updater E2E=${updaterE2eBuild})`);

const { unbundledServerView } = await import('./server-build-view.mjs');
const webServer = path.resolve(root, '../web/build/server');
const sdkDist = path.resolve(root, '../sdk/dist');
const server = await serverBuildHash({
  roots: [webServer, sdkDist, path.join(root, 'resources', 'opencode-server')],
  files: [path.resolve(root, '../../bun.lock'), path.resolve(root, '../web/scripts/bundle-server-runtime.mjs')],
  view: (relative, content, hashedRoot) => (hashedRoot === webServer ? unbundledServerView(relative, content) : content),
});

if (process.argv.includes('--bundle-web-server')) {
  const { bundleServerRuntime } = await import('../../web/scripts/bundle-server-runtime.mjs');
  await bundleServerRuntime(
    webServer,
    await Promise.all(result.outputs.map((output) => output.text())),
  );
}

await fs.writeFile(path.join(root, 'dist-bundle', 'server-build.json'), `${JSON.stringify({ server })}\n`);
await import('./link-web.mjs');
const manifest = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
const appDir = path.resolve(root, manifest.build.directories.app);
const { name, version, main, description, author, homepage, type, dependencies } = manifest;
const web = JSON.parse(await fs.readFile(path.join(root, '../web/package.json'), 'utf8'));
await fs.mkdir(appDir, { recursive: true });
await fs.writeFile(path.join(appDir, 'package.json'), JSON.stringify({
  name, version, main, description, author, homepage, type,
  dependencies: { ...dependencies, [web.name]: web.version },
}));
for (const file of ['dist-bundle', 'preload.cjs', 'browser-panel-preload.cjs']) {
  await fs.cp(path.join(root, file), path.join(appDir, file), { recursive: true });
}
console.log(`[electron] server build ${server} -> dist-bundle/server-build.json`);
