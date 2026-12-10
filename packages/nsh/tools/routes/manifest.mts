// Groups extract.mts' calls by server route and checks that every route the
// port needs a client of its own for has one.
//
//   node packages/nsh/tools/routes/manifest.mts <calls.json> [--write | --check]
//
// The routes come from scripts/verify/requests.json (every request the
// behavior net's scenarios made). A route needs our client when OpenCode does
// not serve it (opencode-routes.txt, from OpenCode's OpenAPI at the pinned
// tag) or when opencode-kit has no typed method for it (kit-routes.txt, the
// paths opencode-kit's code names at the pinned commit). Those served by
// OpenCode take their schemas from its OpenAPI (opencode-openapi.json); the
// others from the React app's calls. A route the React app calls in a way the
// extractor cannot read is declared in overrides.json with what it is.
//
// Exits 1, listing them, when a needed route has neither a call nor an
// override, or a call whose response kind is unknown. --write writes
// routes.manifest.json beside this file.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

type Schema = Record<string, unknown>
type Call = {
  file: string
  line: number
  path: string
  method: string
  query: string[]
  body: { kind: string; schema?: Schema; type?: string }
  response: { kind: string; via: string; schema?: Schema; type?: string; parser?: { module: string; name: string; member?: string } }
}
export type Route = {
  method: string
  path: string
  owner: "openchamber" | "opencode"
  name: string
  params: string[]
  query: string[]
  body: { kind: string; schema?: Schema; type?: string }
  response: { kind: string; schema?: Schema; type?: string; via: string; parser?: Call["response"]["parser"] }
  sites: string[]
}

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, "..", "..", "..", "..")
const args = process.argv.slice(2)
const callsFile = args.find((a) => !a.startsWith("--"))
if (!callsFile) {
  console.error("usage: manifest.mts <calls.json> [--write | --check]")
  process.exit(2)
}
const { calls, defs } = JSON.parse(readFileSync(callsFile, "utf8")) as { calls: Call[]; defs: Record<string, Schema> }
const requests = JSON.parse(readFileSync(join(repo, "scripts/verify/requests.json"), "utf8")) as Record<string, string[]>
const lines = (file: string) => readFileSync(join(here, file), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
const opencode = lines("opencode-routes.txt").map((l) => l.split(" ") as [string, string])
const kit = lines("kit-routes.txt")
const overrides = JSON.parse(readFileSync(join(here, "overrides.json"), "utf8")) as Record<string, Partial<Route> & { why: string }>
const openapi = JSON.parse(readFileSync(join(here, "opencode-openapi.json"), "utf8")) as { paths: Record<string, Record<string, any>>; schemas: Record<string, Schema> }

const segments = (p: string) => p.split("?")[0].split("/").filter(Boolean)
const wild = (s: string) => s.startsWith(":") || s.startsWith("{") || s === "*"
const samePattern = (a: string, b: string) => {
  const x = segments(a)
  const y = segments(b)
  return x.length === y.length && x.every((s, i) => wild(s) || wild(y[i]) || s === y[i])
}

// A folded call path (holes written `{}`) against a route pattern.
const callMatches = (route: string, called: string) => {
  const r = segments(route)
  const c = segments(called)
  if (c.length && c[c.length - 1].endsWith("{}") && c[c.length - 1] !== "{}") c[c.length - 1] = c[c.length - 1].slice(0, -2)
  if (c.length !== r.length) return false
  return r.every((s, i) => {
    const part = c[i]
    if (s.startsWith(":") || s.startsWith("*")) return true
    if (part === "{}") return false
    if (part.includes("{}")) return new RegExp(`^${part.split("{}").map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(s)
    return s === part
  })
}

const all = new Set(Object.values(requests).flat())
const needed: Array<{ method: string; path: string; owner: Route["owner"] }> = []
for (const entry of [...all].sort()) {
  const [method, path] = entry.split(" ")
  const servedByOpenCode = opencode.some(([m, p]) => m === method && samePattern(p, path))
  if (!servedByOpenCode) needed.push({ method, path, owner: "openchamber" })
  else if (!kit.some((p) => samePattern(p, path))) needed.push({ method, path, owner: "opencode" })
}

const name = (method: string, path: string) =>
  [method.toLowerCase().replace(/[^a-z]/g, "_"), ...segments(path).filter((s) => s !== "api").map((s) => s.replace(/^:/, "").replace(/([a-z])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").toLowerCase())]
    .join("_")
    .replace(/_+/g, "_")

// How much a call tells about its response: the most precise reading wins.
const rank = (c: Call) => {
  if (!c.response.schema) return c.response.kind === "json" ? 1 : 2
  const via = c.response.via
  if (via.startsWith("call") || via === "cast" || via === "annotation") return 6
  if (via.startsWith("function result")) return 5
  return 4
}

const routes: Route[] = []
const missing: string[] = []
for (const need of needed) {
  const key = `${need.method} ${need.path}`
  const base = { method: need.method, path: need.path, owner: need.owner, name: name(need.method, need.path), params: segments(need.path).filter((s) => /^[:*]/.test(s)).map((s) => s.slice(1)) }
  if (need.owner === "opencode") {
    const openapiPath = Object.keys(openapi.paths).find((p) => samePattern(p, need.path))
    const op = openapiPath ? openapi.paths[openapiPath][need.method.toLowerCase()] : null
    if (!op) {
      missing.push(`${key}: OpenCode route without an operation in opencode-openapi.json`)
      continue
    }
    const content = op.responses?.["200"]?.content ?? {}
    const json = content["application/json"]
    routes.push({
      ...base,
      query: (op.parameters ?? []).filter((p: any) => p.in === "query").map((p: any) => p.name),
      body: op.requestBody ? { kind: "json", schema: op.requestBody.content?.["application/json"]?.schema } : { kind: "none" },
      response: json ? { kind: "json", schema: json.schema, via: "OpenCode OpenAPI" } : { kind: "status", via: "OpenCode OpenAPI (no body)" },
      sites: [],
    })
    continue
  }
  const methodOf = (c: Call) => (c.method === "?" ? need.method : c.method)
  const staticSegments = (path: string) => segments(path).filter((part) => !part.startsWith(":")).length
  const sites = calls.filter((c) => c.path.startsWith("/api") && methodOf(c) === need.method.replace(/@.*/, "")
    && callMatches(need.path, c.path)
    && !needed.some((other) => other.method === need.method && staticSegments(other.path) > staticSegments(need.path)
      && callMatches(other.path, c.path)))
  const override = overrides[key]
  if (!sites.length && !override) {
    missing.push(`${key}: no call in packages/ui or packages/web`)
    continue
  }
  const best = [...sites].sort((a, b) => rank(b) - rank(a))[0]
  const body = sites.map((s) => s.body).find((b) => b.schema) ?? sites.map((s) => s.body).find((b) => b.kind !== "none") ?? { kind: "none" }
  const route: Route = {
    ...base,
    query: [...new Set(sites.flatMap((s) => s.query))],
    body,
    response: best ? { kind: best.response.kind, schema: best.response.schema, type: best.response.type, via: best.response.via, parser: best.response.parser } : { kind: "status", via: "override" },
    sites: sites.map((s) => `${s.file}:${s.line}`),
  }
  if (override) Object.assign(route, override)
  if (route.response.kind === "json" && !route.response.schema) route.response.via = `${route.response.via}; read as JSON with no type`
  routes.push(route)
}

const typed = routes.filter((r) => r.response.schema).length
const summary = {
  needed: needed.length,
  openchamber: needed.filter((n) => n.owner === "openchamber").length,
  opencode: needed.filter((n) => n.owner === "opencode").length,
  covered: routes.length,
  typedResponses: typed,
  untypedJson: routes.filter((r) => r.response.kind === "json" && !r.response.schema).map((r) => `${r.method} ${r.path}`),
}
console.log(JSON.stringify(summary, null, 2))
if (missing.length) {
  console.error(`${missing.length} routes have no client:\n${missing.map((m) => `  ${m}`).join("\n")}`)
  process.exit(1)
}
const schemaSources = [
  { prefix: "#/defs/", source: defs, used: new Map<string, Schema>() },
  { prefix: "#/components/schemas/", source: openapi.schemas, used: new Map<string, Schema>() },
]
function visitReferences(value: unknown) {
  if (!value || typeof value !== "object") return
  if ("$ref" in value && typeof value.$ref === "string") {
    const ref = value.$ref
    const group = schemaSources.find(({ prefix }) => ref.startsWith(prefix))
    if (!group) throw new Error(`Unsupported schema reference: ${ref}`)
    const name = ref.slice(group.prefix.length)
    if (group.used.has(name)) return
    const schema = group.source[name]
    if (!schema) throw new Error(`Missing schema definition: ${ref}`)
    group.used.set(name, schema)
    visitReferences(schema)
  }
  for (const child of Object.values(value)) visitReferences(child)
}
visitReferences(routes)
const [usedDefs, usedOpenCode] = schemaSources.map(({ used }) => Object.fromEntries(used))
const generated = JSON.stringify({ routes, defs: usedDefs, components: { schemas: usedOpenCode } }, null, 1) + "\n"
const manifestPath = join(here, "routes.manifest.json")
if (args.includes("--write")) {
  writeFileSync(manifestPath, generated)
} else if (args.includes("--check") && readFileSync(manifestPath, "utf8") !== generated) {
  console.error("routes.manifest.json is out of date")
  process.exitCode = 1
}
