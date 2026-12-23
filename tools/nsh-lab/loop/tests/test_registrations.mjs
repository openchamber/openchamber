// node --test tools/nsh-lab/loop/tests/test_registrations.mjs
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { registry } from "../registrations.mjs"

const NSH = fileURLToPath(new URL("../../../../packages/nsh", import.meta.url))
const FIXTURES = join(NSH, "reference/react/fixtures")
const imported = (code) => [...code.matchAll(/from "(\.[^"]+)"/g)].map((match) => match[1])

test("every registration of the checkout leads to files that exist", () => {
  const units = readdirSync(join(NSH, "units")).filter((unit) => {
    const file = join(NSH, "units", unit, "registration.md")
    return existsSync(file) && /^#+ .*reference\/react\/fixtures\/index\.ts/m.test(readFileSync(file, "utf8"))
  })
  assert.ok(units.length > 500, `only ${units.length} registrations found`)
  const lost = units.flatMap((unit) => imported(registry(NSH, unit)).filter((path) => !["", ".ts", ".tsx"].some((end) => existsSync(join(FIXTURES, path + end)))).map((path) => `${unit}: ${path}`))
  assert.deepEqual(lost, [])
})

test("the index comes first, then the unit's registration.md, then its parent's", (t) => {
  const nsh = mkdtempSync(join(tmpdir(), "registrations-"))
  t.after(() => rmSync(nsh, { recursive: true }))
  mkdirSync(join(nsh, "reference/react/fixtures"), { recursive: true })
  writeFileSync(join(nsh, "reference/react/fixtures/index.ts"), `import { A } from "./a";\nimport { B } from "./b";\n  ["a", A],\n  ["b", B],\n`)
  mkdirSync(join(nsh, "units/row"), { recursive: true })
  writeFileSync(join(nsh, "units/row/registration.md"), "## `reference/react/fixtures/index.ts`\n\n```ts\nimport { Row } from \"./fixtures/row\";\n```\n\n```ts\n  [\"row\", Row],\n```\n\n## Another file\n\n```ts\nimport { No } from \"./no\";\n```\n")
  assert.deepEqual(imported(registry(nsh, "b")), ["./b"])
  assert.deepEqual(imported(registry(nsh, "row")), ["./row"])
  assert.match(registry(nsh, "row"), /\["row", Row\]/)
  assert.equal(registry(nsh, "row-open"), registry(nsh, "row"))
  assert.throws(() => registry(nsh, "nothing"), /neither in/)
})
