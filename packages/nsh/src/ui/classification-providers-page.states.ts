import type { RoutingState } from "@/lib/routing/routingApi";

export const CLASSIFICATION_FRAME = { width: 720, height: 960 };

export const CLASSIFICATION_STATE: Pick<RoutingState, "available" | "classifier" | "tokenPresent" | "geminiKeyPresent" | "customEndpoint" | "enterpriseMode"> = {
  available: true,
  tokenPresent: false,
  geminiKeyPresent: true,
  customEndpoint: null,
  enterpriseMode: false,
  classifier: {
    selected: "openrouter",
    effective: "zen-promo",
    sources: [
      { id: "off", usable: true },
      { id: "zen-promo", usable: true },
      { id: "zen-key", usable: false },
      { id: "openrouter", usable: true },
      { id: "vercel", usable: false },
      { id: "gemini", usable: true },
      { id: "custom", usable: false },
    ],
  },
};
