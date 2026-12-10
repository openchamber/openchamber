import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

const repo = resolve(import.meta.dir, "../../../..");
const ui = resolve(repo, "packages/ui/src");
const ledgerPath = process.argv[2];
const outPath = process.argv[3];
if (!ledgerPath || !outPath) throw new Error("usage: bun tools/state/classify.ts <ledger.tsv> <out.tsv> [--layer]");
const layer = process.argv.includes("--layer");
const windowMapFlag = process.argv.indexOf("--window-map");
const windowMapPath = windowMapFlag > 0 ? process.argv[windowMapFlag + 1] : undefined;
const windowSeam = process.argv.includes("--window-seam");

const REACTIVE_FUNCTION_HOOKS = new Set(["useMemo", "useCallback", "useDebugValue"]);
const EXTERNAL_STORE_HOOKS = new Set(["useSyncExternalStore"]);
const LIFECYCLE_HOOKS = new Set([
  "useEffect",
  "useLayoutEffect",
  "useInsertionEffect",
  "useState",
  "useReducer",
  "useRef",
  "useImperativeHandle",
  "useTransition",
  "useDeferredValue",
  "useId",
  "useOptimistic",
  "useActionState",
  "use",
  "useEffectEvent",
]);
const CONTEXT_APIS = new Set(["createContext", "useContext"]);
const RENDER_APIS = new Set(["createElement", "cloneElement", "forwardRef", "memo", "lazy", "Suspense", "Fragment", "Children", "isValidElement", "createPortal", "flushSync", "startTransition", "Component", "PureComponent", "StrictMode", "Activity"]);
const ZUSTAND = /^zustand(\/(vanilla|middleware|shallow|react\/shallow|vanilla\/shallow))?$/;

type Facts = {
  path: string;
  jsx: boolean;
  reactHooks: Set<string>;
  reactOther: Set<string>;
  zustand: Set<string>;
  windowUse: boolean;
  domRefs: boolean;
  localDeps: string[];
  calledHooks: Set<string>;
  contexts: Set<string>;
};

const isFile = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

function resolveLocal(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = resolve(ui, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null;
  for (const candidate of [base + ".ts", base + ".tsx", base, base + "/index.ts", base + "/index.tsx"]) {
    if (/\.(ts|tsx)$/.test(candidate) && isFile(candidate)) return candidate;
  }
  return null;
}

const transpilers = {
  ts: new Bun.Transpiler({ loader: "ts", trimUnusedImports: true }),
  tsx: new Bun.Transpiler({ loader: "tsx", trimUnusedImports: true }),
};

const IMPORT = /import\s+(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\*\s+as\s+([A-Za-z_$][\w$]*)|\{([^}]*)\})?\s*from\s*["']([^"']+)["']/g;

function namedBindings(list: string | undefined): Array<{ imported: string; local: string }> {
  if (!list) return [];
  return list
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [imported, local] = part.split(/\s+as\s+/);
      return { imported: imported.trim(), local: (local ?? imported).trim() };
    });
}

function facts(path: string): Facts {
  const text = readFileSync(path, "utf8");
  const js = transpilers[path.endsWith("x") ? "tsx" : "ts"].transformSync(text);
  const result: Facts = { path, jsx: false, reactHooks: new Set(), reactOther: new Set(), zustand: new Set(), windowUse: false, domRefs: false, localDeps: [], calledHooks: new Set(), contexts: new Set() };
  const reactNames = new Map<string, string>();
  const reactNamespaces = new Set<string>();
  const localHookImports = new Map<string, string>();
  for (const match of js.matchAll(IMPORT)) {
    const [, defaultName, namespace, named, spec] = match;
    const bindings = namedBindings(named);
    if (spec === "react" || spec === "react-dom") {
      if (defaultName) reactNamespaces.add(defaultName);
      if (namespace) reactNamespaces.add(namespace);
      for (const binding of bindings) reactNames.set(binding.local, binding.imported);
      continue;
    }
    if (/jsx-dev-runtime|jsx-runtime/.test(spec)) continue;
    if (ZUSTAND.test(spec)) {
      for (const binding of bindings) result.zustand.add(binding.imported);
      if (defaultName || namespace) result.zustand.add("*");
      continue;
    }
    const local = resolveLocal(path, spec);
    if (!local) continue;
    result.localDeps.push(local);
    for (const binding of bindings) if (/^use[A-Z]/.test(binding.local)) localHookImports.set(binding.local, definingModule(local, binding.imported));
  }
  for (const match of js.matchAll(/export\s+(\*|\{([^}]*)\})\s+from\s*["']([^"']+)["']/g)) {
    const local = resolveLocal(path, match[3]);
    if (!local) continue;
    result.localDeps.push(local);
    if (match[1] === "*") {
      result.calledHooks.add(local);
      continue;
    }
    for (const binding of namedBindings(match[2])) {
      if (/^use[A-Z]/.test(binding.local)) {
        const defining = definingModule(local, binding.imported);
        result.localDeps.push(defining);
        result.calledHooks.add(defining);
      }
    }
  }
  result.jsx = /\bjsxDEV\(|\bjsx\(|\bjsxs\(|\b_jsx\w*\(/.test(js);
  result.windowUse = /(?<![.\w$])(window|document)\b/.test(js.replace(/typeof\s+(window|document)/g, ""));
  result.domRefs = DOM_TYPES.test(text) || DOM_CALLS.test(js);
  const classifyReact = (api: string) => {
    if (REACTIVE_FUNCTION_HOOKS.has(api) || EXTERNAL_STORE_HOOKS.has(api) || LIFECYCLE_HOOKS.has(api) || CONTEXT_APIS.has(api)) result.reactHooks.add(api);
    else if (RENDER_APIS.has(api)) result.reactOther.add(api);
  };
  for (const [local, api] of reactNames) {
    if (new RegExp(`(?<![.\\w$])${local.replace(/\$/g, "\\$")}\\b`).test(js.replace(IMPORT, ""))) classifyReact(api);
  }
  for (const namespace of reactNamespaces) {
    for (const match of js.matchAll(new RegExp(`(?<![.\\w$])${namespace}\\.([A-Za-z_$][\\w$]*)`, "g"))) classifyReact(match[1]);
  }
  for (const match of js.matchAll(/\buseContext\(\s*([A-Za-z_$][\w$]*)/g)) result.contexts.add(match[1]);
  for (const [local, dep] of localHookImports) {
    if (new RegExp(`(?<![.\\w$])${local.replace(/\$/g, "\\$")}\\s*\\(`).test(js)) {
      result.localDeps.push(dep);
      result.calledHooks.add(dep);
    }
  }
  return result;
}

const reexportMemo = new Map<string, Map<string, { from: string; name: string }>>();

function reexportsOf(path: string): Map<string, { from: string; name: string }> {
  let known = reexportMemo.get(path);
  if (known) return known;
  known = new Map();
  for (const match of readFileSync(path, "utf8").matchAll(/export\s+(?:type\s+)?\{([^}]*)\}\s+from\s*["']([^"']+)["']/g)) {
    const from = resolveLocal(path, match[2]);
    if (from) for (const binding of namedBindings(match[1])) known.set(binding.local, { from, name: binding.imported });
  }
  reexportMemo.set(path, known);
  return known;
}

function definingModule(path: string, name: string, seen = new Set<string>()): string {
  if (seen.has(path)) return path;
  seen.add(path);
  const next = reexportsOf(path).get(name);
  return next ? definingModule(next.from, next.name, seen) : path;
}

const DOM_TYPES = /\b(HTML\w*Element|SVG\w*Element|Element|Node|DOMRect|ResizeObserver|IntersectionObserver|MutationObserver)\b(?!\s*[:(])/;
const DOM_CALLS = /\.current\??\.(scroll\w*|getBoundingClientRect|getClientRects|focus|blur|select|addEventListener|removeEventListener|querySelector\w*|style|offset\w+|client\w+|contains|closest|setPointerCapture|releasePointerCapture|parentElement|firstElementChild|children|dataset|classList|setAttribute|getAttribute|animate|matches)\b/;
const APP_CONTEXTS = new Map<string, string | null>([
  ["I18nContext", "src/state/i18n-bridge.ts"],
  ["SyncContext", "src/state/sync-bridge.ts"],
  ["SyncRuntimeContext", "src/state/sync-bridge.ts"],
  ["RuntimeAPIContext", "src/state/runtime-apis-bridge.ts"],
  ["ThemeSystemContext", "src/state/theme-bridge.ts"],
]);
const LAYER_UNSUPPORTED = new Set(["lazy", "Suspense", "use", "createPortal", "flushSync", "useOptimistic", "useActionState"]);

type Verdict = "covered" | "judgement" | "hand";

type Judged = { verdict: Verdict; why: string };

const windowMap = new Map<string, Judged>();

const SEAM_MEMBERS = new Set([
  "window", "document",
  "window.addEventListener", "window.removeEventListener", "window.dispatchEvent",
  "window.setTimeout", "window.clearTimeout", "window.setInterval", "window.clearInterval",
  "window.requestAnimationFrame", "window.cancelAnimationFrame", "window.requestIdleCallback", "window.cancelIdleCallback",
  "window.location", "window.history", "window.open", "window.focus", "window.close",
  "window.localStorage", "window.sessionStorage", "window.navigator", "window.fetch", "window.isSecureContext",
  "window.matchMedia", "window.visualViewport", "window.innerWidth", "window.innerHeight", "window.outerWidth", "window.outerHeight",
  "window.devicePixelRatio", "window.screen", "window.Capacitor",
  "document.addEventListener", "document.removeEventListener", "document.dispatchEvent",
  "document.visibilityState", "document.hidden", "document.hasFocus", "document.documentElement", "document.title",
  "document.activeElement", "document.querySelector", "document.querySelectorAll", "document.getElementById", "document.getSelection",
]);
const SEAM_EVENTS = new Set([
  "resize", "orientationchange", "focus", "blur", "pagehide", "pageshow", "visibilitychange", "freeze", "resume",
  "online", "offline", "popstate", "hashchange",
  "storage", "message", "appinstalled", "beforeinstallprompt", "securitypolicyviolation",
]);
const DOM_MEMBERS = /^document\.(createElement|createElementNS|createTextNode|createRange|createTreeWalker|body|head|fonts|elementFromPoint|execCommand)|^window\.getComputedStyle/;
const SHELL_GLOBAL = /^window\.__(OPENCHAMBER|VSCODE|zustand|openchamber)/;

function seamVerdict(members: string[], events: string[], fallback: Judged): Judged {
  const dom = members.filter((member) => DOM_MEMBERS.test(member));
  if (dom.length > 0) return { verdict: "hand", why: `window seam: DOM-bound (${dom.join(" ")})` };
  const missing = members.filter((member) => !SEAM_MEMBERS.has(member) && !SHELL_GLOBAL.test(member));
  const unheard = events.filter((event) => !SEAM_EVENTS.has(event) && !/^(openchamber:|oc:)|^[A-Z_]+$/.test(event));
  if (missing.length === 0 && unheard.length === 0) return { verdict: "covered", why: "window seam answers its reads and events" };
  if (fallback.verdict === "hand") return fallback;
  return { verdict: "judgement", why: `window seam does not answer: ${[...missing, ...unheard.map((event) => `event ${event}`)].join(" ")}` };
}
if (windowMapPath) {
  const [mapHeader, ...mapRows] = readFileSync(windowMapPath, "utf8").trim().split("\n").map((line) => line.split("\t"));
  const at = (name: string) => mapHeader.indexOf(name);
  for (const row of mapRows) {
    const layerVerdict = row[at("layer_verdict")];
    const verdict: Verdict = layerVerdict.startsWith("judgement") ? "judgement" : layerVerdict === "hand" ? "hand" : "covered";
    const mapped: Judged = { verdict, why: `window/document: ${row[at("class")]}` };
    const list = (name: string) => (row[at(name)] ?? "").split(",").filter(Boolean);
    windowMap.set(row[at("source_path")], windowSeam ? seamVerdict([...list("unguarded_members"), ...list("guarded_members")], list("events"), mapped) : mapped);
  }
}

const ledger = readFileSync(ledgerPath, "utf8").trim().split("\n");
const header = ledger[0].split("\t");
const pathColumn = header.indexOf("source_path");
const classColumn = header.indexOf("port_class");
const rows = ledger.slice(1).map((line) => line.split("\t"));
const classOf = new Map(rows.map((row) => [resolve(repo, row[pathColumn]), row[classColumn]]));
const cPaths = rows.filter((row) => row[classColumn] === "c").map((row) => resolve(repo, row[pathColumn]));

const memo = new Map<string, Facts>();
const factsOf = (path: string) => {
  let known = memo.get(path);
  if (!known) {
    known = facts(path);
    memo.set(path, known);
  }
  return known;
};

function layerVerdict(f: Facts): Judged {
  const unsupported = [...f.reactHooks, ...f.reactOther].filter((api) => LAYER_UNSUPPORTED.has(api));
  if (f.jsx) return { verdict: "hand", why: "renders: JSX" };
  if (unsupported.length > 0) return { verdict: "hand", why: `layer does not do: ${unsupported.join(" ")}` };
  if (f.domRefs) return { verdict: "hand", why: "reads DOM elements (refs, observers, element types)" };
  const unprovided = [...f.contexts].filter((name) => APP_CONTEXTS.has(name) && APP_CONTEXTS.get(name) === null);
  if (unprovided.length > 0) return { verdict: "judgement", why: `reads ${unprovided.join(" ")}, an app-level context NSH does not provide yet` };
  if (f.windowUse) {
    const mapped = windowMap.get(relative(repo, f.path));
    if (!mapped) return { verdict: "judgement", why: "browser globals (window, document): needs a host adapter" };
    if (mapped.verdict !== "covered") return mapped;
  }
  const hooks = [...f.reactHooks];
  return { verdict: "covered", why: hooks.length > 0 ? `hooks layer: ${hooks.join(" ")}` : f.zustand.size > 0 ? `zustand ${[...f.zustand].join(" ")}` : "no React or store binding of its own" };
}

function ownVerdict(f: Facts): Judged {
  if (layer) return layerVerdict(f);
  const hooks = [...f.reactHooks];
  const lifecycle = hooks.filter((hook) => LIFECYCLE_HOOKS.has(hook));
  const context = hooks.filter((hook) => CONTEXT_APIS.has(hook));
  const external = hooks.filter((hook) => EXTERNAL_STORE_HOOKS.has(hook));
  const memoHooks = hooks.filter((hook) => REACTIVE_FUNCTION_HOOKS.has(hook));
  if (f.jsx || f.reactOther.size > 0) return { verdict: "hand", why: `renders: ${[...(f.jsx ? ["JSX"] : []), ...f.reactOther].join(" ")}` };
  if (lifecycle.length > 0) return { verdict: "hand", why: `lifecycle: ${lifecycle.join(" ")}` };
  if (context.length > 0) return { verdict: "judgement", why: `context: ${context.join(" ")}` };
  if (external.length > 0) return { verdict: "judgement", why: `external store: ${external.join(" ")}` };
  const parts = [...(f.zustand.size > 0 ? [`zustand ${[...f.zustand].join(" ")}`] : []), ...(memoHooks.length > 0 ? [`memo hooks ${memoHooks.join(" ")}`] : [])];
  return { verdict: "covered", why: parts.length > 0 ? parts.join("; ") : "no React or store binding of its own" };
}

const settled = new Map<string, Judged>();

function verdictOf(path: string, stack = new Set<string>()): Judged {
  const done = settled.get(path);
  if (done) return done;
  const f = factsOf(path);
  const own = ownVerdict(f);
  if (stack.has(path)) return own;
  stack.add(path);
  let worst = own;
  for (const dep of f.localDeps) {
    if (classOf.get(dep) !== "c" || dep === path || !f.calledHooks.has(dep)) continue;
    const depVerdict = verdictOf(dep, stack);
    if (depVerdict.verdict === "covered") continue;
    if (worst.verdict === "covered") {
      worst = { verdict: "judgement", why: `calls or re-exports a hook of ${relative(ui, dep)}, which is ${depVerdict.verdict === "hand" ? "hand work" : "judgement"}` };
    }
  }
  stack.delete(path);
  settled.set(path, worst);
  return worst;
}

const lines = ["source_path\tbinding_verdict\twhy\tzustand_imports\treact_hooks\twindow_or_document\tdom_elements"];
const counts = { covered: 0, judgement: 0, hand: 0 };
let zustandDirect = 0;
for (const path of cPaths) {
  const f = factsOf(path);
  const { verdict, why } = verdictOf(path);
  counts[verdict] += 1;
  if (f.zustand.size > 0) zustandDirect += 1;
  lines.push([relative(repo, path), verdict, why, [...f.zustand].join(" "), [...f.reactHooks].join(" "), f.windowUse ? "yes" : "", f.domRefs ? "yes" : ""].join("\t"));
}
writeFileSync(outPath, lines.join("\n") + "\n");
console.log(JSON.stringify({ total: cPaths.length, ...counts, zustandDirect }));
