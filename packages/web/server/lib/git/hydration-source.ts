import type { ExecutionControls, HydrationInspectionInput, HydrationPlan, NetworkOperationsOptions, RepositoryAuthority } from './network-execution-contracts.js';
import type { HydrationInspection } from './network-plan-contracts.js';

export const revalidateHydration = async (
  plan: HydrationPlan, controls: ExecutionControls, deadline: number,
  inspect: (input: HydrationInspectionInput) => Promise<HydrationInspection & { nothingToHydrate: boolean }>,
) => {
  const inspection = await inspect({
    directory: plan.directory,
    parentEndpoint: plan.parentEndpoint,
    parentRemoteName: plan.parentRemoteName,
    controls,
    deadline,
  });
  if (inspection.headSha !== plan.expectedHeadSha
    || inspection.sourceRequired !== plan.plannedSourceRequired
    || JSON.stringify(inspection.requirements) !== JSON.stringify(plan.plannedRequirements)
    || JSON.stringify(inspection.transfers) !== JSON.stringify(plan.plannedTransfers)) return 'changed';
  await controls.markStepCompleted('validated');
  return inspection.nothingToHydrate ? 'not-needed' : 'execute';
};

interface HydrationSourceInput {
  directory: string;
  parentRemoteName: string;
  repositoryAuthority: RepositoryAuthority;
  validateGitTransportContext: NonNullable<NetworkOperationsOptions['validateGitTransportContext']>;
  readConfiguredUrl(): Promise<string>;
  inspect(endpoint: string): Promise<{ sourceRequired: boolean; requirements: readonly unknown[] }>;
}

export const resolveHydrationSource = async ({
  directory, parentRemoteName, repositoryAuthority, validateGitTransportContext, readConfiguredUrl, inspect,
}: HydrationSourceInput) => {
  try {
    return (await validateGitTransportContext({
      directory, ...repositoryAuthority, remote: parentRemoteName, endpointKind: 'fetch',
    })).endpoint;
  } catch (error) {
    const configured = (await readConfiguredUrl()).trim();
    const { sourceRequired, requirements } = await inspect(configured);
    if (sourceRequired || requirements.length > 0) throw error;
    return configured;
  }
};
