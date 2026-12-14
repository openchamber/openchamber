import type { useGuestsStore } from "@/lib/guests/store";
import type { InstalledGuest } from "@/lib/guests/types";

export type CatalogExtensionsSectionState = { id: string; width: number; direction: "ltr" | "rtl" };

const guest = (id: string, overrides: Partial<InstalledGuest> = {}): InstalledGuest => ({
  id,
  name: id,
  icon: "icon.svg",
  version: "1.2.0",
  enabled: true,
  capabilities: { requested: [], granted: [] },
  ...overrides,
});

export const catalogExtensionGuests: InstalledGuest[] = [
  guest("resource-monitor", { name: "Resource monitor", icon: "pulse", update: { version: "1.3.0" } }),
];

type GuestsStatus = ReturnType<typeof useGuestsStore.getState>["status"];

export type CatalogScenario = { guests: InstalledGuest[]; status: GuestsStatus };

export const catalogScenarios = {
  default: { guests: catalogExtensionGuests, status: "ready" },
  "approval-paused": {
    guests: [
      guest("excalidraw", { capabilities: { requested: ["files"], granted: [] }, update: { version: "2.0.0" } }),
      guest("resource-monitor", { enabled: false, update: { version: "2.0.0" } }),
    ],
    status: "ready",
  },
  "blocked-installed": {
    guests: [
      guest("excalidraw", { enterpriseBlocked: ["files"] }),
      guest("resource-monitor", { version: "" }),
    ],
    status: "ready",
  },
  "installed-version": { guests: [guest("excalidraw", { version: "0.9.1" })], status: "ready" },
  loading: { guests: [], status: "loading" },
  unsupported: { guests: [], status: "unsupported" },
} satisfies Record<string, CatalogScenario>;

export const catalogExtensionsSectionStates: readonly CatalogExtensionsSectionState[] = [
  { id: "catalog-wide", width: 640, direction: "ltr" },
  { id: "catalog-narrow", width: 320, direction: "ltr" },
  { id: "catalog-rtl", width: 640, direction: "rtl" },
];
