import type { SettingsPageSlug } from "@/lib/settings/metadata";

const allPages: SettingsPageSlug[] = ["about", "projects", "voice", "mcp"];
export type SettingsViewState = {
  id: string;
  width: number;
  direction?: "rtl";
  slug: SettingsPageSlug;
  props: {
    forceMobile: boolean;
    isWindowed?: boolean;
    initialMobileStage?: "nav" | "page-sidebar" | "page-content";
    visiblePageSlugs: SettingsPageSlug[];
  };
};

export const settingsViewStates: readonly SettingsViewState[] = [
  { id: "base", slug: "about", width: 820, props: { forceMobile: false, visiblePageSlugs: allPages } },
  { id: "windowed", slug: "about", width: 820, props: { forceMobile: false, isWindowed: true, visiblePageSlugs: allPages } },
  { id: "mobile", slug: "home", width: 345, props: { forceMobile: true, visiblePageSlugs: allPages } },
  { id: "sidebar", slug: "projects", width: 345, props: { forceMobile: true, initialMobileStage: "page-sidebar", visiblePageSlugs: allPages } },
  { id: "detail", slug: "projects", width: 345, props: { forceMobile: true, initialMobileStage: "page-content", visiblePageSlugs: allPages } },
  { id: "split", slug: "projects", width: 950, props: { forceMobile: false, visiblePageSlugs: allPages } },
  { id: "narrow", slug: "home", width: 245, props: { forceMobile: true, visiblePageSlugs: allPages } },
  { id: "rtl", slug: "about", width: 345, direction: "rtl", props: { forceMobile: true, initialMobileStage: "page-content", visiblePageSlugs: allPages } },
  { id: "voice-web", slug: "about", width: 820, props: { forceMobile: false, visiblePageSlugs: ["voice"] } },
  { id: "voice-desktop", slug: "about", width: 820, props: { forceMobile: false, visiblePageSlugs: ["voice"] } },
  { id: "mcp", slug: "about", width: 820, props: { forceMobile: false, visiblePageSlugs: ["mcp"] } },
];

export const settingsFrameHeight = 525;
export const settingsPages = [
  { slug: "about", group: "general", kind: "single", icon: "information" },
  { slug: "projects", group: "projects", kind: "split", icon: "folders" },
  { slug: "voice", group: "general", kind: "single", icon: "mic" },
  { slug: "mcp", group: "opencode", kind: "single" },
  { slug: "tunnel", group: "projects", kind: "single", icon: "home-smile" },
] as const;

export const voiceCases = [
  { id: "both", showMessageTTSButtons: true, autoReadAloudEnabled: false, dictationEnabled: true, voiceProvider: "openai-compatible" },
  { id: "stt", showMessageTTSButtons: false, autoReadAloudEnabled: false, dictationEnabled: true, voiceProvider: "openai-compatible" },
  { id: "auto", showMessageTTSButtons: false, autoReadAloudEnabled: true, dictationEnabled: true, voiceProvider: "openai-compatible" },
  { id: "local", showMessageTTSButtons: false, autoReadAloudEnabled: true, dictationEnabled: true, voiceProvider: "local" },
  { id: "none", showMessageTTSButtons: false, autoReadAloudEnabled: true, dictationEnabled: false, voiceProvider: "local" },
  { id: "dictation", showMessageTTSButtons: false, autoReadAloudEnabled: true, dictationEnabled: true, voiceProvider: "local" },
  { id: "restore", showMessageTTSButtons: false, autoReadAloudEnabled: true, dictationEnabled: true, voiceProvider: "openai-compatible" },
] as const;
