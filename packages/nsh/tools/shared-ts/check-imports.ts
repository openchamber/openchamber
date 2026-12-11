import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { z } from "zod";

interface SharedModule {
  tests: string[];
  cases: number;
}

export interface Registry {
  modules: Record<string, SharedModule>;
  known: Record<string, string>;
  hot: Record<string, string>;
}

const HotAllowanceSchema = z.object({
  from: z.string().min(1),
  hot: z.string().min(1),
  chain: z.array(z.string().min(1)).min(1),
  reason: z.string().min(1),
  proof: z.string().min(1),
});

const StoreAllowanceSchema = z.object({
  via: z.string().min(1),
  hot: z.string().min(1),
  chain: z.array(z.string().min(1)).min(2),
  reason: z.string().min(1),
  proof: z.string().min(1),
});

const HotAllowancesFile = z.object({ allowances: z.array(z.union([HotAllowanceSchema, StoreAllowanceSchema])) });

export type HotAllowance = z.infer<typeof HotAllowanceSchema>;
export type StoreAllowance = z.infer<typeof StoreAllowanceSchema>;
export type Allowance = HotAllowance | StoreAllowance;

export const parseHotAllowances = (json: string): Allowance[] => HotAllowancesFile.parse(JSON.parse(json)).allowances;

const NshConfig = z.object({ resolve: z.object({ alias: z.record(z.string(), z.string()) }).optional() });

export const hostAliasesOf = (nshJson: string): Set<string> =>
  new Set(Object.entries(NshConfig.parse(JSON.parse(nshJson)).resolve?.alias ?? {})
    .filter(([from, to]) => from.startsWith("@/") && to.startsWith("./src/"))
    .map(([from]) => from));

export const PROOF_CALL = "assertHotModulesIdle";
const SKIP = new Set(["tools", "reference", "node_modules", ".nsh", "units", "bench"]);
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const TYPE_ONLY = /\b(?:import|export)\s+type\s+[\w$\s{},*]*?[\w$}*]\s*\bfrom\s*["']([^"']+)["']/g;

export interface ImportEdge {
  specifier: string;
  typeOnly: boolean;
}

export const importsOf = (text: string): ImportEdge[] => {
  const erased = new Set<number>();
  for (const match of text.matchAll(TYPE_ONLY)) erased.add(match.index + match[0].length);
  return [...text.matchAll(SPECIFIER)].map((match) => ({ specifier: match[1], typeOnly: erased.has(match.index + match[0].length) }));
};

const hostProofImports = new Map<string, readonly string[]>([
  ["src/state/safe-storage.ts", ["@ui/stores/utils/safeStorage"]],
  ["tests/host/adapters.test.tsx", ["@/lib/buildEnv"]],
  ["tests/host/indexeddb-app.tsx", [
    "@/lib/guests/device-storage",
    "@/stores/configCatalogCache",
    "@/sync/transcript-cache",
  ]],
  ["tests/gates/browser-useAnnotationVoice.test.tsx", ["@/components/browser/useAnnotationVoice.test"]],
  ["tests/gates/chat-btw-useBtwPanelState.test.tsx", ["@/components/chat/btw/useBtwPanelState.test"]],
  ["tests/gates/chat-lib-runningSubagentRuns.test.tsx", ["@/components/chat/lib/runningSubagentRuns.test"]],
  ["tests/gates/chat-message-parts-renderPageImages.test.tsx", ["@/components/chat/message/parts/renderPageImages.test"]],
  ["tests/gates/chat-message-parts-usePageAsk.test.tsx", ["@/components/chat/message/parts/usePageAsk.test"]],
  ["tests/gates/chat-pinnedComposerSelection.test.tsx", ["@/components/chat/pinnedComposerSelection.test"]],
  ["tests/gates/chat-requestSource.test.tsx", ["@/components/chat/requestSource.test"]],
  ["tests/gates/chat-work-status-useSubagentReports.test.tsx", ["@/components/chat/work-status/useSubagentReports.test"]],
  ["tests/gates/layout-contextPanelSessionTitles.test.tsx", ["@/components/layout/contextPanelSessionTitles.test"]],
  ["tests/gates/layout-openGuestFrameSurface.test.tsx", ["@/components/layout/openGuestFrameSurface.test"]],
  ["tests/gates/sourceBoard-boardRepository.test.tsx", ["@/components/sourceBoard/boardRepository.test"]],
  ["tests/gates/hooks-useAccountPageNotices.test.tsx", ["@/hooks/useAccountPageNotices.test"]],
  ["tests/gates/hooks-useAssistantStatus.test.tsx", ["@/hooks/useAssistantStatus.test"]],
  ["tests/gates/hooks-useProjectActionsContext.test.tsx", ["@/hooks/useProjectActionsContext.test"]],
  ["tests/gates/hooks-useProjectContextOwner.test.tsx", ["@/hooks/useProjectContextOwner.test"]],
  ["tests/gates/hooks-usePullRequestComparison.test.tsx", ["@/hooks/usePullRequestComparison.test"]],
  ["tests/gates/hooks-useSettingsDirectory.test.tsx", ["@/hooks/useSettingsDirectory.test"]],
  ["tests/gates/lib-workflows-project.test.tsx", ["@/lib/workflows/project.test"]],
  ["tests/gates/stores-useGitStore-repro.test.tsx", ["@/stores/useGitStore.repro.test"]],
  ["tests/gates/stores-useProjectsStore.test.tsx", ["@/stores/useProjectsStore.test"]],
  ["tests/gates/stores-useSnippetsStore.test.tsx", ["@/stores/useSnippetsStore.test"]],
  ["tests/gates/sync-use-sync.test.tsx", ["@/sync/use-sync.test"]],
  ["tests/gates/bridges-app.tsx", [
    "@/contexts/theme-storage",
    "@/contexts/useThemeSystem",
    "@/components/chat/composer/input/useComposerGitStatus",
    "@/hooks/useRuntimeAPIs",
    "@/stores/useGitStore",
    "@/components/session/sidebar/sessions/useZoneProjectNames",
    "@/hooks/useAgentStatusLabel",
    "@/lib/i18n",
    "@/sync/sync-context",
  ]],
  ["tests/window/own/apps-deepLinkNavigation-share.test.tsx", ["@/apps/deepLinkNavigation.share.test"]],
  ["tests/window/own/apps-deepLinkNavigation.test.tsx", ["@/apps/deepLinkNavigation.test"]],
  ["tests/window/own/components-layout-openGuestFrameSurface.test.tsx", ["@/components/layout/openGuestFrameSurface.test"]],
  ["tests/window/own/components-machines-machine-row-text.test.tsx", ["@/components/sections/machines/machine-row-text.test"]],
  ["tests/window/own/components-session-sidebar-list-goneFolderArchive.test.tsx", ["@/components/session/sidebar/list/goneFolderArchive.test"]],
  ["tests/window/own/components-session-sidebar-list-useSessionPrefetch.test.tsx", ["@/components/session/sidebar/list/useSessionPrefetch.test"]],
  ["tests/window/own/components-views-git-useGitOperationRecovery.test.tsx", ["@/components/views/git/useGitOperationRecovery.test"]],
  ["tests/window/own/hooks-useComposerAddress.test.tsx", ["@/hooks/useComposerAddress.test"]],
  ["tests/window/own/hooks-usePullRequestComparison.test.tsx", ["@/hooks/usePullRequestComparison.test"]],
  ["tests/window/own/hooks-useServerTTS.test.tsx", ["@/hooks/useServerTTS.test"]],
  ["tests/window/own/lib-locations-folderPresence.test.tsx", ["@/lib/locations/folderPresence.test"]],
  ["tests/window/own/lib-trackedItems-interest.test.tsx", ["@/lib/trackedItems/interest.test"]],
  ["tests/window/own/stores-useQuotaStore-extensionProviders.test.tsx", ["@/stores/useQuotaStore.extensionProviders.test"]],
  ["tests/window/own/stores-useQuotaStore-machines.test.tsx", ["@/stores/useQuotaStore.machines.test"]],
  ["tests/window/own/stores-useQuotaStore-refresh.test.tsx", ["@/stores/useQuotaStore.refresh.test"]],
  ["tests/window/own/stores-useQuotaStore-same-origin.test.tsx", ["@/stores/useQuotaStore.same-origin.test"]],
  ["tests/window/own/lib-desktop.test.tsx", ["@/lib/desktop.test"]],
  ["tests/window/own/lib-account-phoneAccount.test.tsx", ["@/lib/account/phoneAccount.test"]],
  ["tests/window/own/lib-relay-tunnel-client.test.tsx", ["@/lib/relay/tunnel-client.test"]],
  ["tests/window/own/lib-runtime-auth.test.tsx", ["@/lib/runtime-auth.test"]],
  ["tests/window/own/lib-locations-location.test.tsx", ["@/lib/locations/location.test"]],
  ["tests/window/seam-app.tsx", [
    "@/apps/mobileSecureStorage",
    "@/hooks/useDebouncedValue",
    "@/hooks/worktreeTopologyRevalidation",
    "@/lib/account/phoneAccountSwitch",
    "@/lib/device",
    "@/lib/platform",
    "@/lib/surfaceAttention",
  ]],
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

export interface CheckInput {
  packageDir: string;
  uiSource: string;
  registry: Registry;
  allowances: readonly Allowance[];
  hostAliases?: ReadonlySet<string>;
}

export function checkImports({ packageDir, uiSource, registry, allowances, hostAliases = new Set() }: CheckInput): string[] {
  const keyOf = (module: string) => path.relative(uiSource, module).split(path.sep).join("/");
  const inUi = (file: string) => file.startsWith(uiSource + path.sep);

  const edgesOf = new Map<string, string[]>();
  const uiImports = (module: string): string[] => {
    const known = edgesOf.get(module);
    if (known) return known;
    const next: string[] = [];
    for (const { specifier, typeOnly } of importsOf(readFileSync(module, "utf8"))) {
      if (typeOnly || hostAliases.has(specifier)) continue;
      const base = specifier.startsWith("@/")
        ? path.join(uiSource, specifier.slice(2))
        : specifier.startsWith(".") ? path.resolve(path.dirname(module), specifier) : null;
      const target = base && inUi(base) ? resolveFile(base) : null;
      if (target && !next.includes(target)) next.push(target);
    }
    edgesOf.set(module, next);
    return next;
  };

  const hotChains = (roots: readonly string[], barriers: ReadonlySet<string> = new Set()): Map<string, string[]> => {
    const parent = new Map<string, string | null>();
    const queue: string[] = [];
    for (const root of roots) {
      if (parent.has(root) || barriers.has(root)) continue;
      parent.set(root, null);
      queue.push(root);
    }
    const found = new Map<string, string[]>();
    for (let at = 0; at < queue.length; at += 1) {
      const module = queue[at];
      const key = keyOf(module);
      if (key in registry.hot && !found.has(key)) {
        const chain: string[] = [];
        for (let step: string | null = module; step !== null; step = parent.get(step) ?? null) chain.unshift(keyOf(step));
        found.set(key, chain);
      }
      for (const next of uiImports(module)) {
        if (parent.has(next) || barriers.has(next)) continue;
        parent.set(next, module);
        queue.push(next);
      }
    }
    return found;
  };

  const shipped = (where: string) => where === "App.tsx" || where.startsWith("src/");
  const isLoadGraphProof = (where: string, specifier: string): boolean =>
  where === "tests/window/load-graph.modules.ts" && specifier.startsWith("@/");

const problems: string[] = [];
  const fileAllowances = allowances.flatMap((allowance) => ("from" in allowance ? [allowance] : []));
  const storeAllowances = allowances.flatMap((allowance) => ("via" in allowance ? [allowance] : []));
  const barriers = new Set(storeAllowances.flatMap(({ via }) => {
    const module = resolveFile(path.join(uiSource, via));
    return module ? [module] : [];
  }));
  const reached = new Map<string, Map<string, string[]>>();
  const directImports = new Map<string, string[]>();

  for (const file of walk(packageDir)) {
    const text = readFileSync(file, "utf8");
    const where = path.relative(packageDir, file).split(path.sep).join("/");
    const roots: string[] = [];
    for (const { specifier, typeOnly } of importsOf(text)) {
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
        if (inUi(resolved)) target = resolved;
      }
      if (!target || hostAliases.has(specifier)) continue;
      const module = resolveFile(target);
      if (!module) {
        problems.push(`${where}: ${specifier} names no file in packages/ui/src`);
        continue;
      }
      const key = keyOf(module);
      if (specifier.startsWith(".")) problems.push(`${where}: import packages/ui as "@/${key.replace(/\.tsx?$/, "")}", not by a relative path`);
      if (!typeOnly && !(key in registry.modules) && !(key in registry.known)
        && !hostProofImports.get(where)?.includes(specifier) && !isGeneratedHostTest(where, specifier, key, text) && !isLoadGraphProof(where, specifier)) {
        problems.push(`${where}: ${key} is not in shared-modules.json; prove it with tools/shared-ts/sweep.ts first (tools/shared-ts/README.md)`);
      }
      if (!typeOnly && !roots.includes(module)) roots.push(module);
    }
    directImports.set(where, roots.map(keyOf));
    if (!shipped(where) || roots.length === 0) continue;
    const chains = hotChains(roots, barriers);
    if (chains.size > 0) reached.set(where, chains);
  }

  const proofProblems = (where: string, proofPath: string, names: readonly string[]) => {
    const proof = path.join(packageDir, proofPath);
    if (!existsSync(proof)) return [`${where}: its proof ${proofPath} does not exist`];
    const text = readFileSync(proof, "utf8");
    const found: string[] = [];
    if (!text.includes(`${PROOF_CALL}(`)) found.push(`${where}: its proof ${proofPath} does not call ${PROOF_CALL}`);
    for (const name of names) if (!text.includes(`"${name}"`)) found.push(`${where}: its proof ${proofPath} does not name "${name}"`);
    return found;
  };

  const allowed = new Map<string, HotAllowance>();
  for (const allowance of fileAllowances) {
    const id = `${allowance.from} -> ${allowance.hot}`;
    if (allowed.has(id)) problems.push(`hot-allowances.json: ${id} is listed twice`);
    allowed.set(id, allowance);
  }

  for (const [where, chains] of reached) {
    for (const [hot, chain] of chains) {
      if (allowed.has(`${where} -> ${hot}`)) continue;
      problems.push(`${where}: reaches ${hot} through ${chain.join(" -> ")}, which runs on a hot path in React (${registry.hot[hot]}), and not through an allowed store; the app uses the Rust or NSH counterpart instead, or hot-allowances.json lists this reach with its chain, reason and a proof that calls ${PROOF_CALL}`);
    }
  }

  for (const [id, allowance] of allowed) {
    const where = `hot-allowances.json: ${id}`;
    if (!(allowance.hot in registry.hot)) problems.push(`${where}: ${allowance.hot} is not a hot module in shared-modules.json`);
    if (!reached.get(allowance.from)?.has(allowance.hot)) {
      problems.push(`${where}: ${allowance.from} no longer reaches ${allowance.hot}; remove the allowance`);
      continue;
    }
    const chain = allowance.chain;
    if (chain.at(-1) !== allowance.hot) problems.push(`${where}: the chain must end at ${allowance.hot}`);
    if (!directImports.get(allowance.from)?.includes(chain[0])) problems.push(`${where}: ${allowance.from} does not import ${chain[0]}`);
    for (let at = 0; at + 1 < chain.length; at += 1) {
      const module = resolveFile(path.join(uiSource, chain[at]));
      const next = resolveFile(path.join(uiSource, chain[at + 1]));
      if (!module || !next || !uiImports(module).includes(next)) problems.push(`${where}: ${chain[at]} does not import ${chain[at + 1]}`);
    }
    problems.push(...proofProblems(where, allowance.proof, [allowance.hot]));
  }

  const storeEntries = new Map<string, StoreAllowance>();
  for (const entry of storeAllowances) {
    const id = `${entry.via} -> ${entry.hot}`;
    const where = `hot-allowances.json: via ${id}`;
    if (storeEntries.has(id)) problems.push(`${where} is listed twice`);
    storeEntries.set(id, entry);
    if (!(entry.via in registry.modules) && !(entry.via in registry.known)) problems.push(`${where}: ${entry.via} is not an admitted module in shared-modules.json`);
    if (!(entry.hot in registry.hot)) problems.push(`${where}: ${entry.hot} is not a hot module in shared-modules.json`);
    const chain = entry.chain;
    if (chain[0] !== entry.via || chain.at(-1) !== entry.hot) problems.push(`${where}: the chain must run from ${entry.via} to ${entry.hot}`);
    for (let at = 0; at + 1 < chain.length; at += 1) {
      const module = resolveFile(path.join(uiSource, chain[at]));
      const next = resolveFile(path.join(uiSource, chain[at + 1]));
      if (!module || !next || !uiImports(module).includes(next)) problems.push(`${where}: ${chain[at]} does not import ${chain[at + 1]}`);
    }
    problems.push(...proofProblems(where, entry.proof, [entry.via, entry.hot]));
  }
  for (const via of new Set(storeAllowances.map((entry) => entry.via))) {
    const module = resolveFile(path.join(uiSource, via));
    if (!module) {
      problems.push(`hot-allowances.json: via ${via} names no file in packages/ui/src`);
      continue;
    }
    const reach = hotChains([module]);
    for (const [hot, chain] of reach) {
      if (!storeEntries.has(`${via} -> ${hot}`)) problems.push(`hot-allowances.json: via ${via} also reaches ${hot} through ${chain.join(" -> ")}; list it with its own via entry`);
    }
    for (const entry of storeAllowances) {
      if (entry.via === via && !reach.has(entry.hot)) problems.push(`hot-allowances.json: via ${via} -> ${entry.hot}: ${via} no longer reaches ${entry.hot}; remove the entry`);
    }
  }

  return problems;
}

if (import.meta.main) {
  const packageDir = path.resolve(import.meta.dir, "../..");
  const allowancesPath = path.join(packageDir, "hot-allowances.json");
  // SAFETY: sweep.ts --write-registry writes shared-modules.json in this layout.
  const registry = JSON.parse(readFileSync(path.join(packageDir, "shared-modules.json"), "utf8")) as Registry;
  const problems = checkImports({
    packageDir,
    uiSource: path.resolve(packageDir, "../ui/src"),
    registry,
    allowances: existsSync(allowancesPath) ? parseHotAllowances(readFileSync(allowancesPath, "utf8")) : [],
    hostAliases: hostAliasesOf(readFileSync(path.join(packageDir, "nsh.json"), "utf8")),
  });
  if (problems.length > 0) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
}
