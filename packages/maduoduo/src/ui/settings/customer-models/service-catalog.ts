import bailianLogo from '@/assets/provider-logos/bailian-coding-plan.svg';
import kimiLogo from '@/assets/provider-logos/kimi-for-coding.svg';
import minimaxLogo from '@/assets/provider-logos/minimax-cn-coding-plan.svg';
import openrouterLogo from '@/assets/provider-logos/openrouter.svg';
import zhipuLogo from '@/assets/provider-logos/zhipuai-coding-plan.svg';
import { MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX } from '@maduoduo/shared/build-profile';
import type { I18nKey } from '@/lib/i18n';
import type { ProviderModel, ProviderWithModelList } from '@/stores/config/types';

export type CustomerModelProvider = ProviderWithModelList;
export type CustomerModelModel = ProviderModel;

export interface ServiceEndpoint {
  url: string;
  labelKey: I18nKey;
  descriptionKey?: I18nKey;
}

export interface ServiceProvider {
  id: string;
  label: string;
  logoSrc?: string;
  mark: string;
  baseURL: string;
  markClassName: string;
  endpoints?: ServiceEndpoint[];
}

export interface CustomerModelEntry {
  provider: CustomerModelProvider;
  model: CustomerModelModel;
}

export type CustomerModelCategory = 'channelDedicated' | 'custom' | 'vendors';

export interface CustomerModelGroup {
  service: ServiceProvider;
  category: CustomerModelCategory;
  entries: CustomerModelEntry[];
}

export const SERVICE_PROVIDERS: ServiceProvider[] = [
  { id: 'tokenhub', label: '天枢AI-TokenHub', mark: 'T', baseURL: 'https://ai-tokenhub.com/api/v1', markClassName: 'bg-[var(--surface-muted)] text-foreground' },
  { id: 'modelscope', label: '魔搭ModelScope社区', mark: 'MS', baseURL: 'https://api-inference.modelscope.cn/v1', markClassName: 'bg-[#f5f3ff] text-[#624aff]' },
  { id: 'bailian', label: '阿里云百炼', logoSrc: bailianLogo, mark: 'Q', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', markClassName: 'bg-[#f5efff] text-[#7347ff]',
    endpoints: [
      { url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', labelKey: 'settings.customerModels.billing.payAsYouGo', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1', labelKey: 'settings.customerModels.billing.tokenPlan', descriptionKey: 'settings.customerModels.billing.tokenPlanDescription' },
      { url: 'https://coding.dashscope.aliyuncs.com/v1', labelKey: 'settings.customerModels.billing.codingPlan', descriptionKey: 'settings.customerModels.billing.codingPlanDescription' },
    ] },
  { id: 'openrouter', label: 'OpenRouter', logoSrc: openrouterLogo, mark: 'OR', baseURL: 'https://openrouter.ai/api/v1', markClassName: 'bg-[#f2f3f5] text-[#171f32]' },
  { id: 'tokenrouter', label: 'TokenRouter', mark: 'TR', baseURL: 'https://open.palebluedot.ai/v1', markClassName: 'bg-[#eaf9f2] text-[#087a55]' },
  { id: 'deepseek', label: '深度求索', mark: 'DS', baseURL: 'https://api.deepseek.com/v1', markClassName: 'bg-[#eef4ff] text-[#2463eb]' },
  { id: 'siliconflow', label: '硅基流动', mark: 'SF', baseURL: 'https://api.siliconflow.cn/v1', markClassName: 'bg-[#f5f0ff] text-[#6e29f6]' },
  { id: 'qianfan', label: '百度智能云-千帆', mark: '千', baseURL: 'https://qianfan.baidubce.com/v1', markClassName: 'bg-[#edf5ff] text-[#175cd3]' },
  { id: 'volcengine', label: '火山引擎', mark: 'V', baseURL: 'https://ark.cn-beijing.volces.com/api/v3', markClassName: 'bg-[#edf5ff] text-[#1677ff]',
    endpoints: [
      { url: 'https://ark.cn-beijing.volces.com/api/v3', labelKey: 'settings.customerModels.billing.payAsYouGo', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://ark.cn-beijing.volces.com/api/coding/v3', labelKey: 'settings.customerModels.billing.codingPlan', descriptionKey: 'settings.customerModels.billing.codingPlanDescription' },
    ] },
  { id: 'get-ai-token', label: 'get-ai-token', mark: 'AI', baseURL: 'https://api.getaitoken.com/v1', markClassName: 'bg-[#edfff3] text-[#00be5a]' },
  { id: 'kimi', label: '月之暗面-Kimi', logoSrc: kimiLogo, mark: 'K', baseURL: 'https://api.moonshot.cn/v1', markClassName: 'bg-[#eef4ff] text-[#1783ff] dark:bg-[#dce8f8] dark:text-[#1783ff]',
    endpoints: [
      { url: 'https://api.moonshot.cn/v1', labelKey: 'settings.customerModels.billing.cn', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://api.moonshot.ai/v1', labelKey: 'settings.customerModels.billing.intl', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
    ] },
  { id: 'zhipu', label: '智谱-GLM', logoSrc: zhipuLogo, mark: 'G', baseURL: 'https://open.bigmodel.cn/api/paas/v4', markClassName: 'bg-[#f1efff] text-[#3859ff]',
    endpoints: [
      { url: 'https://open.bigmodel.cn/api/paas/v4', labelKey: 'settings.customerModels.billing.cnPayAsYouGo', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://open.bigmodel.cn/api/coding/paas/v4', labelKey: 'settings.customerModels.billing.cnCodingPlan', descriptionKey: 'settings.customerModels.billing.codingPlanDescription' },
      { url: 'https://api.z.ai/api/paas/v4', labelKey: 'settings.customerModels.billing.intlPayAsYouGo', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://api.z.ai/api/coding/paas/v4', labelKey: 'settings.customerModels.billing.intlCodingPlan', descriptionKey: 'settings.customerModels.billing.codingPlanDescription' },
    ] },
  { id: 'minimax', label: 'MiniMax', logoSrc: minimaxLogo, mark: 'M', baseURL: 'https://api.minimaxi.com/v1', markClassName: 'bg-[#fff0f5] text-[#e2167e]',
    endpoints: [
      { url: 'https://api.minimaxi.com/v1', labelKey: 'settings.customerModels.billing.cn', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://api.minimax.io/v1', labelKey: 'settings.customerModels.billing.intl', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
    ] },
  { id: 'xiaomi-mimo', label: '小米 MiMo', mark: 'Mi', baseURL: 'https://api.xiaomimimo.com/v1', markClassName: 'bg-[var(--surface-muted)] text-foreground',
    endpoints: [
      { url: 'https://api.xiaomimimo.com/v1', labelKey: 'settings.customerModels.billing.payAsYouGo', descriptionKey: 'settings.customerModels.billing.payAsYouGoDescription' },
      { url: 'https://token-plan-cn.xiaomimimo.com/v1', labelKey: 'settings.customerModels.billing.tokenPlan', descriptionKey: 'settings.customerModels.billing.tokenPlanDescription' },
    ] },
  { id: 'custom', label: '自定义服务商', mark: '＋', baseURL: '', markClassName: 'bg-[var(--surface-muted)] text-muted-foreground' },
];

const SERVICE_PROVIDER_BY_ID = new Map(SERVICE_PROVIDERS.map((provider) => [provider.id, provider]));
const HIDDEN_SERVICE_IDS = new Set(['modelscope', 'openrouter', 'tokenrouter']);
const DEDICATED_SERVICE_IDS = new Set(['tokenhub']);

export const normalizeCustomerModelText = (value: string): string => (
  value.trim().toLowerCase().replace(/[\s‑_-]+/g, '')
);

export const inferCustomerServiceID = (provider: CustomerModelProvider): string => {
  const providerID = provider.id.toLowerCase();
  const baseURL = typeof provider.settings?.baseURL === 'string' ? provider.settings.baseURL.toLowerCase() : '';
  const providerName = normalizeCustomerModelText(typeof provider.name === 'string' ? provider.name : '');
  const byID = SERVICE_PROVIDERS.find((item) => item.id !== 'custom' && providerID.includes(`-${item.id}-`));
  if (byID) return byID.id;
  const byURL = SERVICE_PROVIDERS.find((item) => item.baseURL && baseURL.startsWith(item.baseURL.toLowerCase().replace(/\/$/, '')));
  if (byURL) return byURL.id;
  const byName = SERVICE_PROVIDERS.find((item) => item.id !== 'custom' && providerName.includes(normalizeCustomerModelText(item.label)));
  return byName?.id ?? 'custom';
};

export const serviceForCustomerModelProvider = (provider: CustomerModelProvider): ServiceProvider => (
  SERVICE_PROVIDER_BY_ID.get(inferCustomerServiceID(provider)) ?? SERVICE_PROVIDER_BY_ID.get('custom')!
);

export const getCustomerProviderSourceLabel = (provider: CustomerModelProvider): string => {
  const baseURL = typeof provider.settings?.baseURL === 'string' ? provider.settings.baseURL : '';
  try {
    return baseURL ? new URL(baseURL).host : provider.name ?? provider.id;
  } catch {
    return baseURL || provider.name || provider.id;
  }
};

export const customerModelKey = (providerID: string, modelID: string): string => `${providerID}/${modelID}`;

export const createCustomerProviderID = (serviceID: string, modelName: string): string => {
  const suffix = Math.random().toString(36).slice(2, 10);
  const service = serviceID.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
  const model = modelName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'model';
  return `${MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX}${service}-${model}-${suffix}`;
};

export const groupCustomerModels = (
  providers: readonly CustomerModelProvider[],
  options: { query?: string; isChannel?: boolean } = {},
): CustomerModelGroup[] => {
  const normalizedQuery = normalizeCustomerModelText(options.query ?? '');
  const groups = new Map<string, CustomerModelGroup>();

  for (const provider of providers) {
    if (provider.id === 'get-ai-token' && inferCustomerServiceID(provider) !== 'custom') continue;
    const service = serviceForCustomerModelProvider(provider);
    if (HIDDEN_SERVICE_IDS.has(service.id)) continue;
    if (options.isChannel && service.id === 'custom') continue;
    for (const model of provider.models) {
      const searchable = normalizeCustomerModelText(`${service.label} ${provider.name ?? ''} ${model.name ?? ''} ${model.id}`);
      if (normalizedQuery && !searchable.includes(normalizedQuery)) continue;
      const current = groups.get(service.id);
      if (current) {
        current.entries.push({ provider, model });
        continue;
      }
      groups.set(service.id, {
        service,
        category: DEDICATED_SERVICE_IDS.has(service.id) ? 'channelDedicated' : service.id === 'custom' ? 'custom' : 'vendors',
        entries: [{ provider, model }],
      });
    }
  }

  const ordered = SERVICE_PROVIDERS
    .map((service) => groups.get(service.id))
    .filter((group): group is CustomerModelGroup => Boolean(group));
  return [
    ...ordered.filter((group) => group.category === 'channelDedicated'),
    ...ordered.filter((group) => group.category === 'custom'),
    ...ordered.filter((group) => group.category === 'vendors'),
  ];
};

export interface CustomerServiceChoiceGroup {
  category: CustomerModelCategory;
  services: ServiceProvider[];
}

export const listCustomerServiceChoices = (
  options: { isChannel?: boolean } = {},
): CustomerServiceChoiceGroup[] => {
  const selectable = SERVICE_PROVIDERS.filter((service) => (
    !HIDDEN_SERVICE_IDS.has(service.id)
    && service.id !== 'get-ai-token'
    && (options.isChannel ? service.id !== 'custom' : true)
  ));
  const categories: CustomerModelCategory[] = ['channelDedicated', 'custom', 'vendors'];
  return categories
    .map((category) => ({
      category,
      services: selectable.filter((service) => (
        category === 'channelDedicated'
          ? DEDICATED_SERVICE_IDS.has(service.id)
          : category === 'custom'
            ? service.id === 'custom'
            : !DEDICATED_SERVICE_IDS.has(service.id) && service.id !== 'custom'
      )),
    }))
    .filter((group) => group.services.length > 0);
};
