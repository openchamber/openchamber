import { createCustomerProviderID } from './service-catalog';

export interface CustomerModelDraft {
  providerID?: string;
  serviceID: string;
  url: string;
  apiKey: string;
  modelName: string;
  context: string;
  output: string;
  multimodal: boolean;
}

export const DEFAULT_CUSTOMER_MODEL_CONTEXT = '1024000';
export const DEFAULT_CUSTOMER_MODEL_OUTPUT = '131072';

export const emptyCustomerModelDraft = (): CustomerModelDraft => ({
  serviceID: '',
  url: '',
  apiKey: '',
  modelName: '',
  context: DEFAULT_CUSTOMER_MODEL_CONTEXT,
  output: DEFAULT_CUSTOMER_MODEL_OUTPUT,
  multimodal: false,
});

export const customerModelFingerprint = (draft: Pick<CustomerModelDraft, 'url' | 'apiKey' | 'modelName'>): string => (
  JSON.stringify([
    draft.url.trim(),
    draft.apiKey.trim(),
    draft.modelName.trim(),
  ])
);

export interface CustomerModelUpsertInput {
  providerID: string;
  providerName: string;
  providerPackage: string;
  baseURL: string;
  modelID: string;
  modelName: string;
  context: number;
  output: number;
  multimodal: boolean;
  hasCredential: boolean;
}

export const buildCustomerModelUpsertBody = (input: CustomerModelUpsertInput) => ({
  providerID: input.providerID,
  scope: 'user' as const,
  hasCredential: input.hasCredential,
  config: {
    package: input.providerPackage,
    name: input.providerName,
    settings: { baseURL: input.baseURL },
    models: {
      [input.modelID]: {
        name: input.modelName,
        limit: { context: input.context, output: input.output },
        capabilities: {
          input: input.multimodal ? ['text', 'image', 'pdf'] : ['text'],
        },
      },
    },
  },
});

export const buildCustomerModelDiscoveryBody = (input: {
  providerID?: string;
  baseURL: string;
  apiKey: string;
}) => ({
  ...(input.providerID ? { providerID: input.providerID } : {}),
  baseURL: input.baseURL,
  ...(input.apiKey ? { apiKey: input.apiKey } : {}),
  headers: {},
  enrich: false,
});

export const resolveCustomerProviderID = (draft: CustomerModelDraft, modelName: string): string => (
  draft.providerID ?? createCustomerProviderID(draft.serviceID, modelName)
);
