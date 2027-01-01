// external: https://github.com/anomalyco/opencode/blob/v2.3.2/packages/cli/vite.node.config.ts
import { readFileSync, statSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as PromiseSdk from '@opencode/plugin';
import * as EffectSdk from '@opencode/plugin/effect';
import { Tool } from '@opencode/schema/tool';
import * as EffectRoot from 'effect';
import * as EffectAi from 'effect/ai';
import * as EffectCrypto from 'effect/crypto';
import * as EffectEncoding from 'effect/encoding';
import * as EffectHttp from 'effect/http';
import * as EffectNet from 'effect/net';
import * as EffectObservability from 'effect/observability';
import * as EffectProcess from 'effect/process';
import * as EffectSchema from 'effect/schema';
import * as EffectSocket from 'effect/socket';

const SDK_EXPORTS = ['Agent', 'Command', 'Connection', 'Credential', 'Integration', 'Model', 'Plugin', 'Provider', 'Reference', 'Skill'];

const pick = (sdk) => Object.fromEntries(SDK_EXPORTS.map((name) => [name, sdk[name]]));

globalThis[Symbol.for('openchamber.codemode.cards')] = true;
globalThis[Symbol.for('opencode.plugin.v2.promise')] = pick(PromiseSdk);
globalThis[Symbol.for('opencode.plugin.v2.effect')] = { ...pick(EffectSdk), Tool: { Error: Tool.Error } };

const sdkModule = (key, label) => `const sdk = globalThis[Symbol.for(${JSON.stringify(key)})]
if (!sdk) throw new Error(${JSON.stringify(`OpenCode ${label} plugin SDK is unavailable`)})
${SDK_EXPORTS.map((name) => `export const ${name} = sdk.${name}`).join('\n')}`;

const defineModule = (key, label) => `const sdk = globalThis[Symbol.for(${JSON.stringify(key)})]
if (!sdk) throw new Error(${JSON.stringify(`OpenCode ${label} plugin SDK is unavailable`)})
export const define = sdk.Plugin.define`;

const PROMISE = 'opencode.plugin.v2.promise';
const EFFECT = 'opencode.plugin.v2.effect';
const EFFECT_MODULES = 'opencode.plugin.v2.effect.modules';
const EFFECT_URL_PREFIX = 'opencode:effect:';

const effectBarrels = {
  effect: EffectRoot,
  'effect/ai': EffectAi,
  'effect/crypto': EffectCrypto,
  'effect/encoding': EffectEncoding,
  'effect/http': EffectHttp,
  'effect/net': EffectNet,
  'effect/observability': EffectObservability,
  'effect/process': EffectProcess,
  'effect/schema': EffectSchema,
  'effect/socket': EffectSocket,
};

const sharedEffectModules = Object.create(null);
for (const [parent, mod] of Object.entries(effectBarrels)) {
  sharedEffectModules[parent] = mod;
  for (const key of Object.keys(mod)) {
    if (key === 'index' || key === 'default') continue;
    const member = mod[key];
    if (Object(member) === member && !(member instanceof Function)) {
      const subSpecifier = `${parent}/${key}`;
      if (!(subSpecifier in sharedEffectModules)) {
        sharedEffectModules[subSpecifier] = member;
      }
    }
  }
}

globalThis[Symbol.for(EFFECT_MODULES)] = sharedEffectModules;

const sharedEffectSource = (specifier, mod) => {
  const lines = [
    `const modules = globalThis[Symbol.for(${JSON.stringify(EFFECT_MODULES)})];`,
    `if (!modules || !modules[${JSON.stringify(specifier)}]) throw new Error(${JSON.stringify(`OpenCode shared module ${specifier} is unavailable`)});`,
    `const mod = modules[${JSON.stringify(specifier)}];`,
  ];
  const exports = [];
  let index = 0;
  for (const key of Object.keys(mod)) {
    const local = `e${index++}`;
    lines.push(`const ${local} = mod[${JSON.stringify(key)}];`);
    exports.push(`${local} as ${JSON.stringify(key)}`);
  }
  if (exports.length > 0) lines.push(`export { ${exports.join(', ')} };`);
  return lines.join('\n');
};

const sources = {
  'opencode:plugin-v2': sdkModule(PROMISE, 'Promise'),
  'opencode:plugin-promise-plugin': defineModule(PROMISE, 'Promise'),
  'opencode:plugin-promise-tool': 'export {}',
  'opencode:plugin-v2-effect': sdkModule(EFFECT, 'Effect'),
  'opencode:plugin-v2-effect-plugin': defineModule(EFFECT, 'Effect'),
  'opencode:plugin-v2-effect-tool': `const sdk = globalThis[Symbol.for(${JSON.stringify(EFFECT)})]
if (!sdk) throw new Error("OpenCode Effect plugin SDK is unavailable")
export const Error = sdk.Tool.Error`,
};

const specifiers = {
  '@opencode/plugin': 'opencode:plugin-v2',
  '@opencode/plugin/promise/plugin': 'opencode:plugin-promise-plugin',
  '@opencode/plugin/promise/tool': 'opencode:plugin-promise-tool',
  '@opencode/plugin/effect': 'opencode:plugin-v2-effect',
  '@opencode/plugin/effect/plugin': 'opencode:plugin-v2-effect-plugin',
  '@opencode/plugin/effect/tool': 'opencode:plugin-v2-effect-tool',
};

const TYPESCRIPT_EXTENSIONS = new Set(['.ts', '.mts']);

// Asked with the first TypeScript plugin: loading Node's TypeScript parser takes a tenth of a second of every start.
let typescriptMode;
const readTypescriptMode = () => {
  if (typescriptMode) return typescriptMode;
  try {
    stripTypeScriptTypes('enum Marker {}', { mode: 'transform' });
    typescriptMode = 'transform';
  } catch {
    typescriptMode = 'strip';
  }
  return typescriptMode;
};

const typescriptFile = (url) => {
  if (!url?.startsWith('file:')) return null;
  const filename = fileURLToPath(url);
  return TYPESCRIPT_EXTENSIONS.has(path.extname(filename)) ? filename : null;
};

// external: https://github.com/anomalyco/opencode/blob/v2.4.1/packages/plugin/src/source.node.ts prepareSource marks a local plugin's modules with this query
const LOCAL_PLUGIN_PARAMETER = '__opencode_reload';

const isInstalledFile = (url) => {
  if (!url?.startsWith('file:')) return false;
  return fileURLToPath(url).split(path.sep).includes('node_modules');
};

const isLocalPluginFile = (url) =>
  Boolean(url?.startsWith('file:') && new URL(url).searchParams.has(LOCAL_PLUGIN_PARAMETER));

const isPluginImporter = (url) => isInstalledFile(url) || isLocalPluginFile(url);

const installedTypeScript = (url) => (isInstalledFile(url) ? typescriptFile(url) : null);

const localPluginTypeScript = (url) => (isLocalPluginFile(url) ? typescriptFile(url) : null);

const pluginTypeScript = (url) => installedTypeScript(url) ?? localPluginTypeScript(url);

// external: https://bun.com/docs/runtime/module-resolution Bun's order for these suffixes, as Bun 1.4.4 resolves them inside node_modules and in a checkout
const INSTALLED_EXTENSIONS = ['.mjs', '.mts', '.js', '.cjs', '.ts', '.json'];
const CHECKOUT_EXTENSIONS = ['.mts', '.ts', '.mjs', '.js', '.cjs', '.json'];

const TYPESCRIPT_SUBSTITUTIONS = new Map([
  ['.js', ['.ts', '.mts']],
  ['.mjs', ['.mts']],
]);

const UNRESOLVED_CODES = new Set(['ERR_MODULE_NOT_FOUND', 'ERR_UNSUPPORTED_DIR_IMPORT']);

const isFile = (filename) => statSync(filename, { throwIfNoEntry: false })?.isFile() === true;

const resolvePluginImport = (specifier, context, error) => {
  if (!UNRESOLVED_CODES.has(error?.code)) return null;
  if (context.conditions?.includes('require')) return null;
  if (!context.parentURL || !pluginTypeScript(context.parentURL)) return null;
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null;
  const target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
  const extensions = installedTypeScript(context.parentURL) ? INSTALLED_EXTENSIONS : CHECKOUT_EXTENSIONS;
  const indexFiles = extensions.map((candidate) => path.join(target, `index${candidate}`));
  if (specifier.endsWith('/')) {
    const index = indexFiles.find(isFile);
    return index ? pathToFileURL(index).href : null;
  }
  const extension = path.extname(specifier);
  if (extension) {
    const substitutions = TYPESCRIPT_SUBSTITUTIONS.get(extension);
    if (!substitutions) return null;
    const substituted = substitutions.map((candidate) => `${target.slice(0, -extension.length)}${candidate}`).find(isFile);
    return substituted ? pathToFileURL(substituted).href : null;
  }
  const found = extensions.map((candidate) => `${target}${candidate}`).concat(indexFiles).find(isFile);
  return found ? pathToFileURL(found).href : null;
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = specifiers[specifier];
    if (url) return { url, shortCircuit: true };
    if (specifier in sharedEffectModules && isPluginImporter(context.parentURL)) {
      return { url: `${EFFECT_URL_PREFIX}${specifier}`, shortCircuit: true };
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const pluginImport = resolvePluginImport(specifier, context, error);
      if (pluginImport) return nextResolve(pluginImport, context);
      throw error;
    }
  },
  load(url, context, nextLoad) {
    const source = sources[url];
    if (source) return { format: 'module', source, shortCircuit: true };
    if (url.startsWith(EFFECT_URL_PREFIX)) {
      const specifier = url.slice(EFFECT_URL_PREFIX.length);
      const mod = sharedEffectModules[specifier];
      if (mod) return { format: 'module', source: sharedEffectSource(specifier, mod), shortCircuit: true };
    }
    const installed = installedTypeScript(url);
    if (installed) {
      return {
        format: 'module',
        source: stripTypeScriptTypes(readFileSync(installed, 'utf8'), { mode: readTypescriptMode() }),
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});
