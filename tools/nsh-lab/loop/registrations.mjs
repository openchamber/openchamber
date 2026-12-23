// Where a unit's React fixture is registered: the module that serves only this unit to the fixture page.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const IMPORT = /^import [\s\S]*?from "[^"]+";?/gm
const module = (imports, entries) => `import type { ComponentType } from "react";\n${imports.join("\n")}\nexport const fixtures = new Map<string, ComponentType>([${entries}]);`

/** The code that registers one unit's fixture, as a module of `reference/react/fixtures`. Most units have it only in their
 * registration.md, and a state of a unit in the one of its parent. An index of just this unit loads fast and no other
 * fixture can break it. */
export const registry = (nsh, unit) => {
  const indexed = readFileSync(join(nsh, "reference/react/fixtures/index.ts"), "utf8")
  const listed = new RegExp(`^\\s*\\["${unit}", (\\w+)\\],`, "m").exec(indexed)
  if (listed) return module(indexed.match(IMPORT).filter((line) => new RegExp(`\\b${listed[1]}\\b`).test(line)), listed[0])
  let name = unit
  while (name && !existsSync(join(nsh, "units", name, "registration.md"))) name = name.slice(0, Math.max(0, name.lastIndexOf("-")))
  if (!name) throw new Error(`${unit} is neither in reference/react/fixtures/index.ts nor in a registration.md under units/`)
  const sections = readFileSync(join(nsh, "units", name, "registration.md"), "utf8").split(/^#+ /m).filter((section) => section.split("\n")[0].includes("reference/react/fixtures/index.ts"))
  const code = sections.flatMap((section) => [...section.matchAll(/^```\w*\n([\s\S]*?)^```/gm)].map((block) => block[1])).join("\n")
  const imports = code.match(IMPORT)
  if (!imports) throw new Error(`units/${name}/registration.md does not say how to register its React fixture`)
  // Some registrations name the fixture as seen from one folder up.
  return module(imports.map((line) => line.replace(/from "\.\/fixtures\//, 'from "./')), imports.reduce((rest, line) => rest.replace(line, ""), code))
}
