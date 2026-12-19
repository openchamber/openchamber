// Reads how the React app calls the OpenChamber server: every runtimeFetch
// (and fetch, authenticatedAsset, sse) call in packages/ui and packages/web,
// through TypeScript's own checker (typescript/unstable/sync, the TypeScript 7
// API). For each call it folds the path to a route, reads the method, the
// query names, the JSON body's type, and what the response is read as: the
// type the code turns `response.json()` into (a cast, a parse function's
// result, a schema's output, the function's declared result). Types become
// JSON Schema. Writes the raw calls; manifest.ts groups them by route.
//
//   node packages/nsh/tools/routes/extract.mts > calls.json
import { API } from "typescript/unstable/sync"
import { SyntaxKind } from "typescript/unstable/ast"
import { readFileSync } from "node:fs"

const TF = { Any: 1, Unknown: 2, Undefined: 4, Null: 8, Void: 16, String: 32, Number: 64, BigInt: 128, Boolean: 256, StringLiteral: 1024, NumberLiteral: 2048, BooleanLiteral: 8192, EnumLiteral: 32768, Never: 262144, NonPrimitive: 131072, Object: 1048576, TypeParameter: 524288, TemplateLiteral: 4194304, Union: 134217728, Intersection: 268435456 }
const OPTIONAL = 16777216
const ALIAS = 2097152

const root = process.cwd()
const api = new API({ cwd: root })
const PROJECTS = ["packages/web/tsconfig.json", "packages/ui/tsconfig.build.json"]
const snap = api.updateSnapshot({ openProjects: PROJECTS.map((p) => `${root}/${p}`) } as never)

export type Schema = Record<string, unknown>
const HOLE = "{}"
const CALLEES = new Set(["runtimeFetch", "fetch", "authenticatedAsset", "sse"])

type Call = {
  file: string
  line: number
  callee: string
  path: string
  method: string
  query: string[]
  body: { kind: string; schema?: Schema; type?: string }
  response: { kind: string; via: string; schema?: Schema; type?: string; parser?: { module: string; name: string; member?: string } }
}

const calls = new Map<string, Call>()
const defs: Record<string, Schema> = {}

for (const project of snap.getProjects()) {
  process.stderr.write("project " + project.configFileName + "\n")
  const program = project.program
  const checker = project.checker
  const resolveDecl = (node: any): any => {
    const symbol = checker.getSymbolAtLocation(node)
    const resolved = symbol && symbol.flags & ALIAS ? checker.getAliasedSymbol(symbol) : symbol
    return resolved?.valueDeclaration?.resolve(project)
  }

  const fold = (node: any, depth = 0): string => {
    if (!node || depth > 12) return HOLE
    switch (node.kind) {
      case SyntaxKind.StringLiteral:
      case SyntaxKind.NoSubstitutionTemplateLiteral:
        return node.text
      case SyntaxKind.TemplateExpression:
        return node.head.text + node.templateSpans.map((s: any) => fold(s.expression, depth + 1) + s.literal.text).join("")
      case SyntaxKind.BinaryExpression:
        return node.operatorToken.kind === SyntaxKind.PlusToken ? fold(node.left, depth + 1) + fold(node.right, depth + 1) : HOLE
      case SyntaxKind.ParenthesizedExpression:
      case SyntaxKind.AsExpression:
      case SyntaxKind.SatisfiesExpression:
      case SyntaxKind.NonNullExpression:
        return fold(node.expression, depth + 1)
      case SyntaxKind.ConditionalExpression: {
        const a = fold(node.whenTrue, depth + 1)
        const b = fold(node.whenFalse, depth + 1)
        return a === b ? a : a.startsWith("/api") ? a : b
      }
      case SyntaxKind.Identifier:
      case SyntaxKind.PropertyAccessExpression: {
        const decl = resolveDecl(node)
        if (decl && (decl.kind === SyntaxKind.VariableDeclaration || decl.kind === SyntaxKind.PropertyAssignment) && decl.initializer) {
          const text = fold(decl.initializer, depth + 1)
          if (text !== HOLE) return text
        }
        return HOLE
      }
      case SyntaxKind.CallExpression: {
        const callee = node.expression.getText()
        if (/encodeURIComponent|String$|toString$|join$/.test(callee)) return HOLE
        if (node.arguments.length > 0) {
          const first = fold(node.arguments[0], depth + 1)
          if (first.startsWith("/")) return first
        }
        // A helper whose body returns a path built from its parameters.
        const decl = resolveDecl(node.expression)
        const body = decl?.body ?? decl?.initializer?.body
        if (body && body.kind !== SyntaxKind.Block) {
          const text = fold(body, depth + 1)
          if (text.startsWith("/")) return text
        }
        return HOLE
      }
      case SyntaxKind.NewExpression:
        return node.expression.getText() === "URL" && node.arguments?.length ? fold(node.arguments[0], depth + 1) : HOLE
      default:
        return HOLE
    }
  }

  const objectLiteral = (node: any): any => {
    if (!node) return undefined
    if (node.kind === SyntaxKind.ObjectLiteralExpression) return node
    if (node.kind === SyntaxKind.Identifier) {
      const decl = resolveDecl(node)
      if (decl?.kind === SyntaxKind.VariableDeclaration) return objectLiteral(decl.initializer)
    }
    if (node.kind === SyntaxKind.ParenthesizedExpression || node.kind === SyntaxKind.AsExpression) return objectLiteral(node.expression)
    return undefined
  }
  const property = (object: any, name: string) =>
    object?.properties?.find((p: any) => (p.name?.text ?? p.name?.getText?.()) === name)

  // ---- types to JSON Schema --------------------------------------------
  const seen = new Map<number, string>()
  const memo = new Map<number, Schema>()
  const toSchema = (type: any, depth = 0): Schema => {
    if (!type || depth > 12) return {}
    const cached = memo.get(type.id)
    if (cached) return cached
    const made = toSchemaUncached(type, depth)
    memo.set(type.id, made)
    return made
  }
  const toSchemaUncached = (type: any, depth: number): Schema => {
    const f = type.flags
    if (f & TF.Any || f & TF.Unknown) return {}
    if (f & TF.Never) return { not: {} }
    if (f & TF.StringLiteral) return { const: type.value }
    if (f & TF.NumberLiteral) return { const: type.value }
    if (f & TF.BooleanLiteral) return { const: checker.typeToString(type) === "true" }
    if (f & TF.String || f & TF.TemplateLiteral) return { type: "string" }
    if (f & TF.Number || f & TF.BigInt) return { type: "number" }
    if (f & TF.Boolean) return { type: "boolean" }
    if (f & TF.Null) return { type: "null" }
    if (f & TF.Undefined || f & TF.Void) return { "x-undefined": true }
    if (f & TF.Union) {
      const parts = (type.getTypes() ?? []).map((t: any) => toSchema(t, depth + 1))
      const both = parts.some((p: Schema) => p.const === true) && parts.some((p: Schema) => p.const === false)
      const rest = both ? [...parts.filter((p: Schema) => typeof p.const !== "boolean"), { type: "boolean" }] : parts
      return rest.length === 1 ? rest[0] : { anyOf: rest }
    }
    if (f & TF.Intersection) return { allOf: (type.getTypes() ?? []).map((t: any) => toSchema(t, depth + 1)) }
    if (f & TF.TypeParameter) {
      const constraint = checker.getBaseConstraintOfType(type)
      return constraint && constraint.id !== type.id ? toSchema(constraint, depth + 1) : {}
    }
    if (f & TF.Object || f & TF.NonPrimitive) {
      if (checker.isArrayType(type) || checker.isTupleType(type)) {
        const args = checker.getTypeArguments(type)
        if (checker.isTupleType(type)) return { type: "array", prefixItems: args.map((t: any) => toSchema(t, depth + 1)) }
        return { type: "array", items: toSchema(args[0], depth + 1) }
      }
      const name = checker.typeToString(type)
      if (/^(Date|Blob|File|ArrayBuffer|Uint8Array|Response|Promise<.*>|Map<.*>|Set<.*>|Function|\(.*\) => .*)$/.test(name)) return { "x-ts": name }
      const named = name.length < 80 && /^[A-Z][A-Za-z0-9_]*(<.*>)?$/.test(name) ? name : null
      if (/^(HTMLElement|Element|Node|Window|Document|Event|AbortSignal|Headers|Request|URL|ReadableStream|WritableStream|EventTarget|MouseEvent|KeyboardEvent)\b/.test(name)) return { "x-ts": name }
      if (named) {
        const key = seen.get(type.id)
        if (key) return { $ref: `#/defs/${key}` }
        const defKey = `${named}#${type.id}`
        seen.set(type.id, defKey)
        defs[defKey] = objectSchema(type, depth)
        return { $ref: `#/defs/${defKey}` }
      }
      return objectSchema(type, depth)
    }
    return { "x-ts": checker.typeToString(type) }
  }
  const objectSchema = (type: any, depth: number): Schema => {
    const properties: Record<string, Schema> = {}
    const required: string[] = []
    for (const prop of checker.getPropertiesOfType(type)) {
      const propType = checker.getTypeOfSymbol(prop)
      if (propType && checker.getSignaturesOfType(propType, 0).length && !(propType.flags & TF.Union)) continue
      const schema = toSchema(propType, depth + 1)
      properties[prop.name] = schema
      const alternatives = Array.isArray(schema.anyOf) ? schema.anyOf : []
      if (!(prop.flags & OPTIONAL) && schema["x-undefined"] !== true
        && !alternatives.some((alternative) => alternative["x-undefined"] === true)) required.push(prop.name)
    }
    const out: Schema = { type: "object", properties, required }
    const index = checker.getIndexInfosOfType(type)
    if (index.length) out.additionalProperties = toSchema((index[0] as any).valueType ?? (index[0] as any).type, depth + 1)
    return out
  }

  // ---- what the response is read as --------------------------------------
  const unwrapPromise = (type: any): any => {
    if (!type) return type
    const name = checker.typeToString(type)
    if (name.startsWith("Promise<")) return checker.getTypeArguments(type)[0]
    return type
  }
  const enclosingFunction = (node: any): any => {
    let n = node.parent
    while (n && ![SyntaxKind.FunctionDeclaration, SyntaxKind.ArrowFunction, SyntaxKind.FunctionExpression, SyntaxKind.MethodDeclaration].includes(n.kind)) n = n.parent
    return n
  }
  const declaredResult = (fn: any): any => {
    if (!fn) return undefined
    const signature = checker.getSignatureFromDeclaration(fn)
    return signature ? unwrapPromise(checker.getReturnTypeOfSignature(signature)) : undefined
  }
  const consumerType = (jsonCall: any): { type: any; via: string; parser?: any } | null => {
    let n = jsonCall
    while (n.parent && [SyntaxKind.AwaitExpression, SyntaxKind.ParenthesizedExpression].includes(n.parent.kind)) n = n.parent
    const parent = n.parent
    if (!parent) return null
    if (parent.kind === SyntaxKind.AsExpression || parent.kind === SyntaxKind.SatisfiesExpression) {
      return { type: checker.getTypeFromTypeNode(parent.type), via: "cast" }
    }
    if (parent.kind === SyntaxKind.CallExpression && parent.arguments.includes(n)) {
      const callee = parent.expression
      let type = checker.getTypeAtLocation(parent)
      const calleeText = callee.getText()
      if (/safeParse$/.test(calleeText)) type = type && checker.getPropertyOfType(type, "data") ? checker.getNonNullableType(checker.getTypeOfSymbol(checker.getPropertyOfType(type, "data")!)) : type
      const decl = resolveDecl(callee.kind === SyntaxKind.PropertyAccessExpression ? callee.expression : callee)
      const exported = decl ? exportName(decl) : null
      return { type: unwrapPromise(type), via: `call ${calleeText}`, parser: exported ? { ...exported, member: callee.kind === SyntaxKind.PropertyAccessExpression ? callee.name.text : undefined } : undefined }
    }
    if (parent.kind === SyntaxKind.VariableDeclaration) {
      if (parent.type) return { type: checker.getTypeFromTypeNode(parent.type), via: "annotation" }
      return { type: checker.getTypeAtLocation(parent.name), via: "variable" }
    }
    if (parent.kind === SyntaxKind.ReturnStatement || parent.kind === SyntaxKind.ArrowFunction) {
      return { type: declaredResult(enclosingFunction(n)), via: "function result" }
    }
    return null
  }
  const exportName = (decl: any): { module: string; name: string } | null => {
    let n = decl
    while (n && n.kind !== SyntaxKind.VariableStatement && n.kind !== SyntaxKind.FunctionDeclaration) n = n.parent
    if (!n) return null
    const exported = n.modifiers?.some((m: any) => m.kind === SyntaxKind.ExportKeyword)
    const name = decl.name?.text
    return exported && name ? { module: decl.getSourceFile().fileName.replace(root + "/", ""), name } : null
  }

  const readResponse = (call: any, sf: any): Call["response"] => {
    let n = call
    while (n.parent && ([SyntaxKind.AwaitExpression, SyntaxKind.ParenthesizedExpression].includes(n.parent.kind)
      || (n.parent.kind === SyntaxKind.ConditionalExpression && n.parent.condition !== n))) n = n.parent
    const holder = n.parent
    const fn = enclosingFunction(call)
    const scope = fn?.body ?? sf
    let name: string | null = null
    if (holder?.kind === SyntaxKind.VariableDeclaration && holder.name.kind === SyntaxKind.Identifier) name = holder.name.text
    const uses: Array<{ method: string; node: any }> = []
    const visit = (node: any) => {
      if (node.kind === SyntaxKind.CallExpression && node.expression.kind === SyntaxKind.PropertyAccessExpression) {
        const target = node.expression.expression
        const method = node.expression.name.text
        const isOurs = name ? target.kind === SyntaxKind.Identifier && target.text === name : target === n || target.expression === n
        if (isOurs && ["json", "text", "blob", "arrayBuffer", "body"].includes(method)) {
          let fromError = false
          for (let child = node, parent = node.parent; parent && parent !== scope; child = parent, parent = parent.parent) {
            if (name && parent.kind === SyntaxKind.IfStatement && child === parent.thenStatement
              && parent.expression.getText().includes(`!${name}.ok`)) {
              fromError = true
              break
            }
          }
          if (!fromError) uses.push({ method, node })
        }
      }
      node.forEachChild(visit)
    }
    if (name) scope.forEachChild(visit)
    else if (holder?.kind === SyntaxKind.PropertyAccessExpression) visit(holder.parent)
    const json = uses.find((u) => u.method === "json")
    if (json) {
      const consumer = consumerType(json.node)
      if (consumer?.type && !(consumer.type.flags & (TF.Any | TF.Unknown))) {
        return { kind: "json", via: consumer.via, schema: toSchema(consumer.type), type: checker.typeToString(consumer.type), parser: consumer.parser }
      }
      return { kind: "json", via: consumer?.via ? `${consumer.via} (any)` : "untyped" }
    }
    const other = uses[0]
    if (other) return { kind: other.method === "text" ? "text" : "binary", via: other.method }
    return { kind: "unknown", via: "no direct success body read" }
  }

  const readBody = (init: any): Call["body"] => {
    const body = property(init, "body")
    if (!body) return { kind: "none" }
    const value = body.kind === SyntaxKind.ShorthandPropertyAssignment ? body.name : body.initializer
    if (value?.kind === SyntaxKind.CallExpression && /JSON\.stringify$/.test(value.expression.getText())) {
      const type = checker.getTypeAtLocation(value.arguments[0])
      return { kind: "json", schema: toSchema(type), type: checker.typeToString(type) }
    }
    const type = value ? checker.typeToString(checker.getTypeAtLocation(value)) : ""
    if (/FormData/.test(type)) return { kind: "multipart", type }
    if (/Blob|File|ArrayBuffer|Uint8Array/.test(type)) return { kind: "binary", type }
    return { kind: "text", type }
  }

  // A helper of the app's that takes the path (`requestJson(schema, "/api/x")`,
  // `command("/api/terminal/1/resize", "POST", body)`): the call is the
  // route's call; the method is a literal argument or an init's `method`, and
  // the response is what the helper's call resolves to.
  const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"])
  const wrapperCall = (node: any, callee: string, sf: any, text: string, fileName: string) => {
    if (!callee || /^(includes|startsWith|endsWith|toBe|toContain|of|set|get|has|push|replace|match|test|URL|join|log|warn|error|buildUrl)$/.test(callee)) return
    const index = node.arguments.findIndex((arg: any) => fold(arg).startsWith("/api/"))
    if (index < 0) return
    const path = fold(node.arguments[index])
    const line = text.slice(0, node.getStart(sf)).split("\n").length
    const key = `${fileName}:${line}:${node.getStart(sf)}`
    if (calls.has(key)) return
    let method = "?"
    let init: any
    for (const arg of node.arguments) {
      const literal = fold(arg).toUpperCase()
      if (METHODS.has(literal)) method = literal
      const object = objectLiteral(arg)
      if (object) {
        init = object
        const m = property(object, "method")
        if (m) method = fold(m.initializer).toUpperCase()
      }
    }
    let response: Call["response"]
    try {
      const type = unwrapPromise(checker.getTypeAtLocation(node))
      const name = type ? checker.typeToString(type) : ""
      if (!type || type.flags & (TF.Any | TF.Unknown) || /^Response\b/.test(name)) response = { kind: "json", via: `helper ${callee} (untyped)` }
      else if (type.flags & (TF.Void | TF.Undefined)) response = { kind: "status", via: `helper ${callee}` }
      else response = { kind: "json", via: `helper ${callee}`, schema: toSchema(type), type: name }
    } catch (error) { response = { kind: "error", via: String(error).slice(0, 200) } }
    // An init (`{ method, body }`) carries the body; otherwise a plain object
    // argument after the path is the JSON body (`command(path, "POST", { cols, rows })`).
    const isInit = init && (property(init, "method") || property(init, "body"))
    const plain = node.arguments.slice(index + 1).find((arg: any) => arg.kind === SyntaxKind.ObjectLiteralExpression && !(property(arg, "method") || property(arg, "body")))
    const body: Call["body"] = isInit
      ? readBody(init)
      : plain
        ? { kind: "json", schema: toSchema(checker.getTypeAtLocation(plain)), type: checker.typeToString(checker.getTypeAtLocation(plain)) }
        : { kind: method === "GET" ? "none" : "unknown" }
    calls.set(key, { file: fileName.replace(root + "/", ""), line, callee: `helper:${callee}`, path, method: METHODS.has(method) ? method : "?", query: [...path.matchAll(/[?&]([A-Za-z0-9_\[\]]+)=/g)].map((m) => m[1]), body, response })
  }

  for (const fileName of program.getSourceFileNames()) {
    if (!/\/packages\/(ui|web)\/src\//.test(fileName) || /\.(test|fixture|stories|bench)\.|\/__tests__\//.test(fileName)) continue
    const sf = program.getSourceFile(fileName)
    if (!sf) continue
    const text = readFileSync(fileName, "utf8")
    if (!text.includes("/api")) continue
    const visit = (node: any) => {
      if (node.kind === SyntaxKind.CallExpression) {
        const callee = node.expression.kind === SyntaxKind.Identifier ? node.expression.text : node.expression.name?.text
        if (!CALLEES.has(callee) && node.arguments.length) wrapperCall(node, callee, sf, text, fileName)
        if (CALLEES.has(callee) && node.arguments.length) {
          const line = text.slice(0, node.getStart(sf)).split("\n").length
          const key = `${fileName}:${line}:${node.getStart(sf)}`
          if (!calls.has(key)) {
            const path = fold(node.arguments[0])
            if (path.startsWith("/api") || path === HOLE) {
              const init = objectLiteral(node.arguments[1])
              const methodProp = property(init, "method")
              const method = methodProp ? fold(methodProp.initializer).toUpperCase() : "GET"
              const query = [...path.matchAll(/[?&]([A-Za-z0-9_\[\]]+)=/g)].map((m) => m[1])
              if (calls.size % 25 === 0) process.stderr.write(`${calls.size} calls, ${fileName.replace(root + "/", "")}\n`)
              let response: Call["response"]
              try { response = readResponse(node, sf) } catch (error) { response = { kind: "error", via: String(error).slice(0, 200) } }
              calls.set(key, { file: fileName.replace(root + "/", ""), line, callee, path, method: method === HOLE ? "?" : method, query, body: readBody(init), response })
            }
          }
        }
      }
      node.forEachChild(visit)
    }
    sf.forEachChild(visit)
  }
}
api.close()
process.stdout.write(JSON.stringify({ calls: [...calls.values()], defs }, null, 1))
