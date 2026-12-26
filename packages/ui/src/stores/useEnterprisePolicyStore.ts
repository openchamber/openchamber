import { z } from 'zod';
import { create } from 'zustand';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { useRoutingStore } from '@/stores/useRoutingStore';

const permissionModeSchema = z.enum(['ask', 'safety', 'auto']);

const workflowPolicySchema = z.object({
  enabled: z.boolean(),
  autoApprove: z.enum(['never', 'leads', 'always']).nullable(),
  webhooksReadOnly: z.boolean(),
});

const NO_WORKFLOW_POLICY: z.infer<typeof workflowPolicySchema> = { enabled: true, autoApprove: null, webhooksReadOnly: false };

const enterprisePolicySchema = z.object({
  enterpriseMode: z.boolean(),
  source: z.enum(['policy-file', 'environment']).nullable(),
  organization: z.string().min(1).nullable(),
  policyError: z.string().min(1).nullable(),
  networkAccessBlocked: z.boolean().default(false),
  devicesBlocked: z.boolean().default(false),
  relayBlocked: z.boolean().default(false),
  skipOnboarding: z.boolean().default(false),
  remoteMachines: z.boolean().default(false),
  remoteMachineFiles: z.boolean().default(false),
  opencodeBinary: z.string().min(1).nullable().default(null),
  doNotTrack: z.boolean().default(false),
  permissionModes: z.array(permissionModeSchema).nullable().default(null),
  permissionDefaultMode: permissionModeSchema.nullable().default(null),
  workflows: workflowPolicySchema.default(NO_WORKFLOW_POLICY),
});

type EnterprisePolicy = z.infer<typeof enterprisePolicySchema> & { status: 'unknown' | 'known' };

const UNKNOWN_POLICY: EnterprisePolicy = {
  status: 'unknown',
  enterpriseMode: false,
  source: null,
  organization: null,
  policyError: null,
  networkAccessBlocked: false,
  devicesBlocked: false,
  relayBlocked: false,
  skipOnboarding: false,
  remoteMachines: false,
  remoteMachineFiles: false,
  opencodeBinary: null,
  doNotTrack: false,
  permissionModes: null,
  permissionDefaultMode: null,
  workflows: NO_WORKFLOW_POLICY,
};

const NO_POLICY: EnterprisePolicy = { ...UNKNOWN_POLICY, status: 'known', remoteMachines: true, remoteMachineFiles: true };

const fetchEnterprisePolicy = async (signal?: AbortSignal): Promise<EnterprisePolicy | null> => {
  const response = await runtimeFetch('/api/openchamber/enterprise-policy', signal ? { signal } : {});
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Enterprise policy request failed (${response.status})`);
  return { ...enterprisePolicySchema.parse(await response.json()), status: 'known' };
};

interface EnterprisePolicyStoreState extends EnterprisePolicy {
  load: (signal?: AbortSignal) => Promise<EnterprisePolicy | null>;
  resetForRuntime: () => void;
}

let loadGeneration = 0;

export const useEnterprisePolicyStore = create<EnterprisePolicyStoreState>()((set) => ({
  ...UNKNOWN_POLICY,

  load: async (signal) => {
    const generation = ++loadGeneration;
    try {
      const policy = (await fetchEnterprisePolicy(signal)) ?? NO_POLICY;
      if (generation === loadGeneration) set(policy);
      return policy;
    } catch (error) {
      console.warn('[enterprise] policy read failed:', error instanceof Error ? error.message : error);
      return null;
    }
  },

  resetForRuntime: () => {
    loadGeneration += 1;
    set(UNKNOWN_POLICY);
  },
}));

export const readEnterpriseModeNow = async (): Promise<boolean | null> => {
  try {
    return (await fetchEnterprisePolicy())?.enterpriseMode ?? false;
  } catch {
    return null;
  }
};

export const readConfirmedEnterpriseMode = async (): Promise<boolean | null> => {
  try {
    return (await fetchEnterprisePolicy())?.enterpriseMode ?? null;
  } catch {
    return null;
  }
};

export const useJevBlockedByEnterprise = (): boolean => {
  const enterpriseMode = useEnterpriseMode();
  const jevAvailable = useRoutingStore((state) => state.jevAvailable);
  return enterpriseMode && !jevAvailable;
};

export const useEnterpriseMode = (): boolean => {
  const fromPolicy = useEnterprisePolicyStore((state) => state.enterpriseMode);
  const fromRouting = useRoutingStore((state) => state.enterpriseMode);
  return fromPolicy || fromRouting;
};
