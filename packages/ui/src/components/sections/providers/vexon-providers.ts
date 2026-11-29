export const VEXON_PROVIDER_IDS = [
  'vexon-codex',
  'vexon-deepseek',
  'vexon-gemini',
  'vexon-grok',
  'vexon-glm',
  'vexon-kimi',
  'vexon-anthropic',
] as const;

export const VEXON_GROUP_LABELS = {
  'vexon-codex': 'Codex',
  'vexon-deepseek': 'DeepSeek',
  'vexon-gemini': 'Gemini',
  'vexon-grok': 'Grok',
  'vexon-glm': 'GLM',
  'vexon-kimi': 'Kimi',
  'vexon-anthropic': 'Anthropic',
} satisfies Record<string, string>;

const GROUP_LABEL_ENTRIES = new Map(Object.entries(VEXON_GROUP_LABELS));

export const VEXON_HIDDEN_PROVIDER_IDS = ['openai'] as const;

const HIDDEN_PROVIDER_SET = new Set<string>(VEXON_HIDDEN_PROVIDER_IDS);

export const isVexonProviderId = (providerId: string | null | undefined): boolean =>
  providerId?.startsWith('vexon-') === true;

export const isHiddenVexonProviderId = (providerId: string | null | undefined): boolean =>
  typeof providerId === 'string' && HIDDEN_PROVIDER_SET.has(providerId);

export const vexonGroupLabel = (providerId: string): string => {
  const known = GROUP_LABEL_ENTRIES.get(providerId);
  if (known) return known;
  const raw = providerId.slice('vexon-'.length);
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : providerId;
};
