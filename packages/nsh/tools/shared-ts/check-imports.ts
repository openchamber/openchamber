import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const packageDir = path.resolve(import.meta.dir, "../..");
const uiSource = path.resolve(packageDir, "../ui/src");
interface SharedModule {
  tests: string[];
  cases: number;
}

interface Registry {
  modules: Record<string, SharedModule>;
  known: Record<string, string>;
  hot: Record<string, string>;
}

// SAFETY: sweep.ts --write-registry writes shared-modules.json in this layout.
const registry = JSON.parse(readFileSync(path.join(packageDir, "shared-modules.json"), "utf8")) as Registry;
const SKIP = new Set(["tools", "reference", "node_modules", ".nsh", "units", "bench"]);
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

const hostProofImports = new Map<string, readonly string[]>([
  ["src/state/safe-storage.ts", ["@ui/stores/utils/safeStorage"]],
  ["tests/host/adapters.test.tsx", ["@/lib/buildEnv"]],
  ["tests/hooks/pilot/branch-diff-scope.test.tsx", ["@/components/views/branchDiffScope.test"]],
  ["tests/hooks/pilot/use-existing-repository-summary.test.tsx", ["@/components/session/useExistingRepositorySummary.test"]],
  ["tests/hooks/pilot/use-git-operation-recovery.test.tsx", ["@/components/views/git/useGitOperationRecovery.test"]],
  ["tests/hooks/pilot/use-provider-logo.test.tsx", ["@/hooks/useProviderLogo.test"]],
  ["tests/hooks/use-hook-app.tsx", [
    "@/components/session/sidebar/sessions/useSessionRowMenuState",
    "@/components/session/useExistingRepositorySummary",
    "@/lib/api/types",
    "@/lib/runtime-switch",
    "@/sync/lead-avatar-picks",
  ]],
  ["tests/state/binding-app.tsx", [
    "@/components/session/sidebar/projects/useProjectSessionLists",
    "@/components/session/sidebar/sessions/sessionOwnership",
    "@/lib/runtime-switch",
    "@/sync/lead-avatar-picks",
  ]],
  ["tests/state/host-modules.test.tsx", ["@/lib/runtime-switch", "@/stores/utils/safeStorage"]],
  ["tests/state/persist-app.tsx", ["@/stores/appLinkTrustStore"]],
  ["tests/state/pilot/app-link-trust-store.test.tsx", ["@/stores/appLinkTrustStore.test"]],
  ["tests/state/pilot/lead-avatar-picks.test.tsx", ["@/sync/lead-avatar-picks.test"]],
  ["tests/state/pilot/pr-watch.test.tsx", ["@/sync/pr-watch.test"]],
  ["tests/state/pilot/session-live-work.test.tsx", ["@/sync/session-live-work.test"]],
  ["tests/state/pilot/session-ordering.test.tsx", ["@/sync/session-ordering.test"]],
  ["tests/state/pilot/use-commit-selection-store.test.tsx", ["@/stores/useCommitSelectionStore.test"]],
  ["tests/state/pilot/use-pull-request-selection-store.test.tsx", ["@/stores/usePullRequestSelectionStore.test"]],
  ["tests/state/pilot/use-session-multi-select-store.test.tsx", ["@/stores/useSessionMultiSelectStore.test"]],
]);

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith(".") || SKIP.has(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });

const resolveFile = (base: string): string | null => {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
};

const isGeneratedHostTest = (where: string, specifier: string, key: string, text: string): boolean =>
  /^tests\/host\/ui-gen\/[^/]+\.test\.tsx$/.test(where)
  && /^@\/.+\.(?:test|spec)$/.test(specifier)
  && /\.(?:test|spec)\.tsx?$/.test(key)
  && text === `import "../../../src/host/install";\nimport "${specifier}";\n`;

const keyOf = (module: string) => path.relative(uiSource, module).split(path.sep).join("/");

const hotReached = new Map<string, string | null>();
// The first hot module `module` reaches through its own imports, or null.
const reachesHot = (module: string, trail: Set<string> = new Set()): string | null => {
  const key = keyOf(module);
  if (key in registry.hot) return key;
  if (hotReached.has(key)) return hotReached.get(key) ?? null;
  if (trail.has(key)) return null;
  // A miss found under a cut cycle may be incomplete; only the outermost
  // call has walked everything its module reaches.
  const outermost = trail.size === 0;
  trail.add(key);
  let found: string | null = null;
  for (const [, specifier] of readFileSync(module, "utf8").matchAll(SPECIFIER)) {
    const base = specifier.startsWith("@/")
      ? path.join(uiSource, specifier.slice(2))
      : specifier.startsWith(".") ? path.resolve(path.dirname(module), specifier) : null;
    const next = base && base.startsWith(uiSource + path.sep) ? resolveFile(base) : null;
    if (!next) continue;
    found = reachesHot(next, trail);
    if (found) break;
  }
  if (found || outermost) hotReached.set(key, found);
  return found;
};

const shipped = (file: string) => file === path.join(packageDir, "App.tsx") || file.startsWith(path.join(packageDir, "src") + path.sep);

const problems: string[] = [];
for (const file of walk(packageDir)) {
  const text = readFileSync(file, "utf8");
  const where = path.relative(packageDir, file).split(path.sep).join("/");
  for (const [, specifier] of text.matchAll(SPECIFIER)) {
    let target: string | null = null;
    if (specifier.startsWith("@/")) target = path.join(uiSource, specifier.slice(2));
    else if (specifier.startsWith("@ui/")) {
      if (!hostProofImports.get(where)?.includes(specifier)) {
        problems.push(`${where}: ${specifier} uses the host adapter alias; import shared modules as "@/…"`);
        continue;
      }
      target = path.join(uiSource, specifier.slice(4));
    } else if (specifier.startsWith(".")) {
      const resolved = path.resolve(path.dirname(file), specifier);
      if (resolved.startsWith(uiSource + path.sep)) target = resolved;
    }
    if (!target) continue;
    const module = resolveFile(target);
    if (!module) {
      problems.push(`${where}: ${specifier} names no file in packages/ui/src`);
      continue;
    }
    const key = path.relative(uiSource, module).split(path.sep).join("/");
    if (specifier.startsWith(".")) problems.push(`${where}: import packages/ui as "@/${key.replace(/\.tsx?$/, "")}", not by a relative path`);
    if (!(key in registry.modules) && !(key in registry.known)
      && !hostProofImports.get(where)?.includes(specifier) && !isGeneratedHostTest(where, specifier, key, text)) {
      problems.push(`${where}: ${key} is not in shared-modules.json; prove it with tools/shared-ts/sweep.ts first (tools/shared-ts/README.md)`);
    }
    const hot = shipped(file) ? reachesHot(module) : null;
    if (hot) {
      const through = hot === key ? "" : ` through ${key}`;
      problems.push(`${where}: imports ${hot}${through}, which runs on a hot path in React (${registry.hot[hot]}); the app uses the Rust or NSH counterpart instead`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
