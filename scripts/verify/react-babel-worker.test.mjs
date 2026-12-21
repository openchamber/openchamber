import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import { coldReactBabel } from "./react-babel-worker.mjs"

const web = new URL("../../packages/web/", import.meta.url)
const require = createRequire(new URL("package.json", web))
const { default: react } = await import(pathToFileURL(require.resolve("@vitejs/plugin-react")).href)
const id = fileURLToPath(new URL("src/fixture.tsx", web))
const source = `/*${"x".repeat(1024)}*/
export function Fixture({ items }) {
  return <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
}`

for (const hmr of [true, false]) {
  test(`cold worker preserves React output and hands failures back to Vite, HMR ${hmr}`, async t => {
    const setup = { plugins: [require.resolve("babel-plugin-react-compiler")] }
    const babel = react({ babel: setup }).flat().find(plugin => plugin.name === "vite:react-babel")
    let local = 0
    const api = { setup, transformMiss(...args) { local++; return babel.transform.handler(...args) } }
    const config = {
      root: fileURLToPath(web), base: "/", server: { hmr }, experimental: {}, command: "serve", isProduction: false,
      plugins: [{ name: "openchamber:react-babel-cache", api }],
    }
    await babel.configResolved(config)
    const plugin = coldReactBabel()
    t.after(() => plugin.closeBundle())
    plugin.configResolved(config)
    for (let i = 0; i < 7; i++) await api.transformMiss("export const a = 1", id)
    for (const ssr of [false, true]) {
      const expected = await babel.transform.handler(source, id, { ssr })
      const actual = await api.transformMiss(source, id, { ssr })
      assert.equal(JSON.stringify(actual), JSON.stringify(expected))
    }
    assert.equal(local, 7)
    await assert.rejects(api.transformMiss(`${source}\nconst broken = ;`, id), /Unexpected token/)
    assert.equal(local, 8)
    assert.match((await api.transformMiss(source, id)).code, /Fixture/)
    assert.equal(local, 8)
    await plugin.closeBundle()
    await api.transformMiss(source, id)
    assert.equal(local, 9)
  })
}
