import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { cacheReactBabel } from "../../packages/web/vite-react-babel-cache.ts"
import { coldReactBabel } from "./react-babel-worker.mjs"

const web = new URL("../../packages/web/", import.meta.url)
const require = createRequire(new URL("package.json", web))
const load = name => import(pathToFileURL(require.resolve(name)).href)
const { reactCompilerPreset } = await load("@vitejs/plugin-react")
const { default: babelPlugin } = await load("@rolldown/plugin-babel")
const { resolveConfig } = await load("vite")
const setup = {}
const compiler = () => babelPlugin({ presets: [reactCompilerPreset(setup)] })
const environment = { name: "client", config: { consumer: "client" } }
const context = { environment, error({ message }) { throw new Error(message) } }
const id = fileURLToPath(new URL("src/fixture.tsx", web))
const source = `/*${"x".repeat(1024)}*/
export function Fixture({ items }: { items: string[] }) {
  return <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
}`
const configFor = (hmr, plugins) => ({
  root: fileURLToPath(web), base: "/", server: { hmr }, experimental: {}, command: "serve", isProduction: false, plugins,
})

for (const hmr of [true, false]) {
  test(`cold worker preserves compiler output and hands failures back to Vite, HMR ${hmr}`, async t => {
    const babel = await compiler()
    let local = 0
    const api = { setup, transformMiss(...args) { local++; return babel.transform.handler.apply(this, args) } }
    const config = configFor(hmr, [{ name: "openchamber:react-babel-cache", api }])
    babel.configResolved(config)
    babel.applyToEnvironment(environment)
    const plugin = coldReactBabel()
    t.after(() => plugin.closeBundle())
    plugin.configResolved(config)
    const transform = code => api.transformMiss.call(context, code, id)
    for (let i = 0; i < 7; i++) await transform("export const a = 1")
    const expected = await babel.transform.handler.call(context, source, id)
    assert.match(expected.code, /react\/compiler-runtime/)
    assert.equal(expected.map.sourcesContent[0], source)
    assert.equal(JSON.stringify(await transform(source)), JSON.stringify(expected))
    assert.equal(local, 7)
    await assert.rejects(transform(`${source}\nconst broken = ;`), /Unexpected token/)
    assert.equal(local, 8)
    assert.match((await transform(source)).code, /react\/compiler-runtime/)
    assert.equal(local, 8)
    await plugin.closeBundle()
    assert.equal(JSON.stringify(await transform(source)), JSON.stringify(expected))
    assert.equal(local, 9)
  })

  test(`a warm start returns the compiled module and its source map without compiling again, HMR ${hmr}`, async t => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), "react-babel-cache-")))
    t.after(() => rmSync(directory, { recursive: true, force: true }))
    const root = realpathSync(fileURLToPath(new URL("../../", import.meta.url)))
    async function start() {
      const [babel, cache] = await cacheReactBabel(compiler(), { directory, root, setup })
      const config = configFor(hmr, [babel, cache])
      babel.configResolved(config)
      babel.applyToEnvironment(environment)
      cache.configResolved(config)
      const original = cache.api.transformMiss
      let misses = 0
      cache.api.transformMiss = function (...args) { misses++; return original.apply(this, args) }
      return { misses: () => misses, transform: code => babel.transform.handler.call(context, code, id) }
    }
    const cold = await start()
    const compiled = await cold.transform(source)
    assert.match(compiled.code, /react\/compiler-runtime/)
    assert.deepEqual(compiled.map.sources, [id])
    assert.equal(compiled.map.sourcesContent[0], source)
    assert.equal(await cold.transform("export const a = 1"), undefined)
    await assert.rejects(cold.transform(`${source}\nconst broken = ;`), /Unexpected token/)
    assert.equal(cold.misses(), 3)
    // Linked worktrees share entries, so the stored map names the file without its checkout.
    const stored = readdirSync(directory).map(name => JSON.parse(readFileSync(join(directory, name), "utf8")))
    assert.equal(stored.length, 2)
    assert.deepEqual(stored.find(entry => entry.map).map.sources, ["@@openchamber-checkout-root@@/packages/web/src/fixture.tsx"])
    const warm = await start()
    assert.equal(JSON.stringify(await warm.transform(source)), JSON.stringify(compiled))
    assert.equal(await warm.transform("export const a = 1"), undefined)
    assert.equal(warm.misses(), 0)
    await assert.rejects(warm.transform(`${source}\nconst broken = ;`), /Unexpected token/)
  })
}

for (const name of ["web", "vscode"]) {
  test(`the ${name} build runs the React Compiler and keeps its browser targets`, async t => {
    const configFile = fileURLToPath(new URL(`../../packages/${name}/vite.config.ts`, import.meta.url))
    const config = await resolveConfig({ configFile, logLevel: "error" }, "build", "production", "production")
    assert.deepEqual(config.build.target, ["chrome107", "edge107", "firefox104", "safari16"])
    const babel = config.plugins.find(plugin => plugin.name === "@rolldown/plugin-babel")
    // A build closes the plugin's compile workers this way; without it they keep the test alive.
    t.after(() => babel.closeBundle.call({ meta: { watchMode: false } }))
    assert.equal(babel.applyToEnvironment(environment), true)
    assert.match((await babel.transform.handler.call(context, source, id)).code, /react\/compiler-runtime/)
  })
}
