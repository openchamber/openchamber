import type { ModelPickerRailSection } from "@/components/model-picker/useModelPickerSectionRail";

export type ModelPickerSectionRailState = {
  id: string;
  width: number;
  height?: number;
  direction: "ltr" | "rtl";
  reorder: boolean;
  props: {
    sections: readonly ModelPickerRailSection[];
    activeSectionKey: string | null;
    ariaLabel: string;
  };
};

const favorites: ModelPickerRailSection = { sectionKey: "favorites", label: "Favorites", rowIndex: 0 };
const recent: ModelPickerRailSection = { sectionKey: "recent", label: "Recent", rowIndex: 3 };
const provider = (providerId: string, label: string, rowIndex: number): ModelPickerRailSection => ({
  sectionKey: `provider:${providerId}`,
  label,
  rowIndex,
  providerId,
});

const anthropic = provider("anthropic", "Anthropic", 6);
const openai = provider("openai", "OpenAI", 10);
const google = provider("google", "Google", 14);
const opencodeZen = provider("opencode", "OpenCode Zen", 6);
const opencodeGo = provider("opencode-go", "OpenCode Go", 10);
const bedrockEu = provider("amazon-bedrock", "Amazon Bedrock (EU Frankfurt)", 6);
const bedrockUs = provider("amazon-bedrock-us", "Amazon Bedrock (US Virginia)", 10);

const base = [favorites, recent, anthropic, openai, google];
const many = [
  favorites,
  recent,
  anthropic,
  openai,
  google,
  provider("mistral", "Mistral", 18),
  provider("groq", "Groq", 22),
  provider("deepseek", "DeepSeek", 26),
  provider("xai", "xAI", 30),
  provider("openrouter", "OpenRouter", 34),
];

const LIST = "Models";

export const modelPickerSectionRailStates: readonly ModelPickerSectionRailState[] = [
  { id: "model-picker-section-rail-base", width: 320, direction: "ltr", reorder: true, props: { sections: base, activeSectionKey: "provider:openai", ariaLabel: LIST } },
  { id: "model-picker-section-rail-pinned-active", width: 320, direction: "ltr", reorder: true, props: { sections: base, activeSectionKey: "favorites", ariaLabel: LIST } },
  { id: "model-picker-section-rail-recent-active", width: 320, direction: "ltr", reorder: true, props: { sections: base, activeSectionKey: "recent", ariaLabel: LIST } },
  { id: "model-picker-section-rail-none-active", width: 320, direction: "ltr", reorder: true, props: { sections: base, activeSectionKey: null, ariaLabel: LIST } },
  { id: "model-picker-section-rail-overflow", width: 320, height: 160, direction: "ltr", reorder: true, props: { sections: many, activeSectionKey: "provider:openrouter", ariaLabel: LIST } },
  { id: "model-picker-section-rail-sublabels", width: 320, direction: "ltr", reorder: true, props: { sections: [favorites, opencodeZen, opencodeGo, anthropic], activeSectionKey: "provider:opencode-go", ariaLabel: LIST } },
  { id: "model-picker-section-rail-long-labels", width: 320, direction: "ltr", reorder: true, props: { sections: [bedrockEu, bedrockUs, google], activeSectionKey: "provider:amazon-bedrock", ariaLabel: "A list of every model from every connected provider, grouped by provider" } },
  { id: "model-picker-section-rail-providers-only", width: 320, direction: "ltr", reorder: true, props: { sections: [anthropic, openai, google], activeSectionKey: "provider:anthropic", ariaLabel: LIST } },
  { id: "model-picker-section-rail-pinned-only", width: 320, direction: "ltr", reorder: true, props: { sections: [favorites, recent], activeSectionKey: "recent", ariaLabel: LIST } },
  { id: "model-picker-section-rail-single-provider", width: 320, direction: "ltr", reorder: true, props: { sections: [favorites, anthropic], activeSectionKey: "provider:anthropic", ariaLabel: LIST } },
  { id: "model-picker-section-rail-no-reorder", width: 320, direction: "ltr", reorder: false, props: { sections: base, activeSectionKey: "provider:google", ariaLabel: LIST } },
  { id: "model-picker-section-rail-empty", width: 320, direction: "ltr", reorder: true, props: { sections: [], activeSectionKey: null, ariaLabel: LIST } },
  { id: "model-picker-section-rail-translated", width: 320, direction: "ltr", reorder: true, props: { sections: [{ ...favorites, label: "Обране" }, { ...recent, label: "Нещодавні" }, opencodeZen, opencodeGo], activeSectionKey: "recent", ariaLabel: "Моделі" } },
  { id: "model-picker-section-rail-narrow", width: 160, direction: "ltr", reorder: true, props: { sections: base, activeSectionKey: "provider:anthropic", ariaLabel: LIST } },
  { id: "model-picker-section-rail-rtl", width: 320, direction: "rtl", reorder: true, props: { sections: [{ ...favorites, label: "المفضلة" }, { ...recent, label: "الأخيرة" }, opencodeZen, opencodeGo, google], activeSectionKey: "provider:opencode", ariaLabel: "النماذج" } },
];
