const LOGO_ALIAS = new Map<string, string>([
  ["codex", "openai"],
  ["chatgpt", "openai"],
  ["claude", "anthropic"],
  ["claude-agent", "claude-code"],
  ["cline-pass", "cline"],
  ["gemini", "google"],
  ["evroc-ai", "evroc"],
  ["evrocai", "evroc"],
  ["ollama-cloud", "ollama"],
  ["wafer-ai", "wafer.ai"],
  ["wafer", "wafer.ai"],
  ["copilot", "github-copilot"],
]);

const BRAND_LOGO_ALIAS = new Map<string, string>([
  ["glm", "zhipuai-coding-plan"],
  ["zhipu-ai", "zhipuai-coding-plan"],
  ["grok", "xai"],
  ["x-ai", "xai"],
  ["kimi", "kimi-for-coding"],
  ["moonshotai", "kimi-for-coding"],
  ["moonshot-ai", "kimi-for-coding"],
  ["minimax", "minimax-coding-plan"],
  ["minimax-cn", "minimax-cn-coding-plan"],
  ["bailian", "bailian-coding-plan"],
  ["z-ai", "zai"],
  ["lm-studio", "lmstudio"],
  ["open-router", "openrouter"],
  ["mistral-ai", "mistral"],
  ["perplexity-ai", "perplexity"],
  ["together-ai", "togetherai"],
  ["hugging-face", "huggingface"],
  ["fireworks", "fireworks-ai"],
  ["deepseek-ai", "deepseek"],
  ["cohere-ai", "cohere"],
]);

const REMOTE_LOGO_ALIAS = new Map<string, string>([
  ["kimi-for-coding", "moonshotai"],
  ["alibaba-token-plan-cn", "alibaba-token-plan"],
]);

const COMMAND_CODE_PROVIDER_IDS = new Set(["command-code", "commandcode", "command_code", "command code"]);

const aliasOf = (id: string, withBrands: boolean) => LOGO_ALIAS.get(id) ?? (withBrands ? BRAND_LOGO_ALIAS.get(id) : undefined);

const normalizeProviderId = (providerId: string | null | undefined) =>
  (providerId ?? "")
    .toLowerCase()
    .trim()
    .replace(/^models\./, "")
    .replace(/^provider\./, "")
    .replace(/\s+/g, "-");

export function logoCandidates(providerId: string | null | undefined, withBrands = true): string[] {
  const normalized = normalizeProviderId(providerId);
  if (!normalized) return [];
  const compact = normalized.replace(/[^a-z0-9_\-./:]/g, "");
  const primary = compact.split(/[/:]/)[0] || compact;
  const prefixAlias = compact.startsWith("exe-") ? "exe-dev" : undefined;
  const candidates = [prefixAlias, aliasOf(compact, withBrands), aliasOf(primary, withBrands), compact, primary].filter(
    (value): value is string => Boolean(value && value.length > 0),
  );
  return [...new Set(candidates)];
}

export function providerLogoIds(providerId: string): string[] {
  return [providerId, ...logoCandidates(providerId, false)];
}

export function providerLogoSources<T>(providerId: string | null | undefined, bundled: Record<string, T>) {
  const candidates = logoCandidates(providerId);
  const local = candidates.find((candidate) => candidate in bundled) ?? null;
  const first = candidates[0];
  const remote = first ? (REMOTE_LOGO_ALIAS.get(first) ?? first) : null;
  return {
    localLogoSrc: local ? bundled[local] : null,
    remoteLogoSrc: remote ? `https://models.dev/logos/${remote}.svg` : null,
  };
}

export function providerLogoFallbackIcon(providerId: string | null | undefined): "terminal-box" | null {
  return providerId && COMMAND_CODE_PROVIDER_IDS.has(providerId.trim().toLowerCase()) ? "terminal-box" : null;
}
