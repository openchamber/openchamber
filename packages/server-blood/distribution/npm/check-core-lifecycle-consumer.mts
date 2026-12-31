import { createOpenCodeLifecycleRuntime } from '@openchamber/web/server/lib/opencode/lifecycle.js';
import type {
  ManagedOpenCodeLaunchSpec, ManagedOpenCodeProcess, ManagedOpenCodeProcessSnapshot, OpenCodeHealthFailure, OpenCodeHealthFailureSnapshot,
  OpenCodeHealthProbeResult, OpenCodeHealthResult, OpenCodeLaunchDiagnostics, OpenCodeLifecycleDependencies, OpenCodeLifecycleState,
  OpenCodeRestartDiagnostics,
} from '@openchamber/web/server/lib/opencode/lifecycle.js';
import { prepareManagedOpenCodeEnv, withManagedOpenCodeProxy } from '@openchamber/web/server/lib/opencode/managed-opencode-env.js';
import { managedOpenCodeSpawnEnv, type ManagedOpenCodeProxy } from '@openchamber/web/server/lib/opencode/managed-proxy-env.js';
import { attachSharedService, type SharedOpenCodeServiceConnector, type SharedServiceLifecycleTarget } from '@openchamber/web/server/lib/opencode/shared-service.js';
import type { ProviderEntity } from '@openchamber/web/server/lib/opencode/config-v2-contracts.js';
import { parseNpmSpec, isGitSpec } from '@openchamber/web/server/lib/opencode/plugin-spec.js';
import { stripUiPasswordEnv } from '@openchamber/web/server/lib/ui-auth/password-env.js';
import type { ListedSkill } from '@openchamber/web/server/lib/opencode/skills.js';

declare const deps: OpenCodeLifecycleDependencies;
declare const connector: SharedOpenCodeServiceConnector;
declare const target: SharedServiceLifecycleTarget;
const runtime: ReturnType<typeof createOpenCodeLifecycleRuntime> = createOpenCodeLifecycleRuntime(deps);
const server: ManagedOpenCodeProcess = await runtime.startOpenCode();
const replaced: boolean = await runtime.restartOpenCode('reason', { whileStopped: async () => {} });
const state: OpenCodeLifecycleState = deps.state;
const failure: OpenCodeHealthFailure | null = state.lastOpenCodeHealthFailure;
const snapshot: OpenCodeHealthFailureSnapshot | null = state.lastOpenCodeHealthFailure;
const last: ManagedOpenCodeProcessSnapshot | null = state.lastManagedOpenCodeProcess;
const diagnostics: OpenCodeRestartDiagnostics | null = state.lastOpenCodeRestartDiagnostics;
const launch: OpenCodeLaunchDiagnostics | null = state.lastOpenCodeLaunchDiagnostics;
const spec: ManagedOpenCodeLaunchSpec = { binary: 'opencode', args: [] };
const result: OpenCodeHealthResult = { healthy: true, failure: null };
const probe: OpenCodeHealthProbeResult = { ...result, at: 1 };
const { env, proxy }: { env: NodeJS.ProcessEnv; proxy: ManagedOpenCodeProxy } = managedOpenCodeSpawnEnv(prepareManagedOpenCodeEnv(process.env), spec);
stripUiPasswordEnv(withManagedOpenCodeProxy(env));
const shared: boolean = await attachSharedService(connector, target, { stopManaged: true });
const provider: ProviderEntity = { compatibility: { supportsPromptCacheKey: true } };
const git: boolean = isGitSpec('owner/repo');
const parsed = parseNpmSpec('name@1.0.0');
const skill: Pick<ListedSkill, 'modelSkillId'> = { modelSkillId: 'id' };
// @ts-expect-error A plugin specifier is text.
parseNpmSpec(1);
// @ts-expect-error The restart task has to be asynchronous.
await runtime.restartOpenCode('reason', { whileStopped: () => 1 });
export { diagnostics, failure, git, last, launch, parsed, probe, provider, proxy, replaced, server, shared, skill, snapshot };
