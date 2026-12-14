import type { InstalledGuest } from "@/lib/guests/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";

export const integrationSource = { ...unknownProviderDescriptor("fixture-forge"), label: "Fixture Forge" };
export const integrationTracker = { ...unknownTrackerDescriptor("fixture-tracker"), name: "Fixture Tracker" };
export const integrationExtensionTracker = { ...unknownTrackerDescriptor("ext-fixture-integration"), name: "Extension tracker" };

export const integrationGuest = {
  id: "fixture-built-in",
  name: "Built-in connector",
  icon: "tools",
  source: "bundled",
  integration: { name: "Built-in connector", description: "Connect to the fixture workspace.", auth: "token" },
  capabilities: { requested: [], granted: [] },
} satisfies InstalledGuest;

export const inactiveIntegrationGuest: InstalledGuest = {
  ...integrationGuest,
  id: "fixture-disabled",
  enabled: false,
  name: "Disabled connector",
  integration: { ...integrationGuest.integration, name: "Disabled connector" },
};

export const localIntegrationGuest: InstalledGuest = {
  ...integrationGuest,
  id: "fixture-integration",
  source: "path",
  name: "חיבור לצוות עם כותרת ארוכה לתצוגה צרה",
  integration: { ...integrationGuest.integration, name: "חיבור לצוות עם כותרת ארוכה לתצוגה צרה" },
};

export const integrationsPageStates = [
  { id: "desktop", width: 720, label: "Desktop" },
  { id: "populated", width: 720, label: "Built-in cards" },
  { id: "tracker-only", width: 720, label: "Tracker only" },
  { id: "trackers-unavailable", width: 720, label: "Unavailable trackers" },
  { id: "extension-tracker", width: 720, label: "Extension tracker" },
  { id: "enterprise", width: 720, label: "Enterprise" },
  { id: "vscode", width: 720, label: "VS Code" },
  { id: "mobile", width: 320, label: "Mobile" },
  { id: "narrow-rtl", width: 320, label: "Narrow RTL" },
] as const;

export type IntegrationsPageState = (typeof integrationsPageStates)[number];

export function integrationsFixtureData(id: IntegrationsPageState["id"]) {
  const populated = id === "populated" || id === "vscode";
  const mobile = id === "mobile";
  const rtl = id === "narrow-rtl";
  const extension = id === "extension-tracker";
  const trackerOnly = id === "tracker-only" || id === "trackers-unavailable";
  return {
    sourceControlProviders: populated ? [integrationSource] : [],
    trackerDescriptors: populated || trackerOnly ? [integrationTracker] : extension ? [integrationExtensionTracker] : [],
    guests: populated ? [integrationGuest, inactiveIntegrationGuest] : rtl ? [localIntegrationGuest] : [],
    activeBuiltInGuests: populated ? [integrationGuest] : [],
    enterpriseMode: id === "enterprise",
    isVSCodeRuntime: id === "vscode",
    isMobile: mobile,
    mobileSurface: mobile,
    trackersAvailable: id !== "trackers-unavailable" && id !== "vscode",
    direction: rtl ? "rtl" as const : "ltr" as const,
  };
}
