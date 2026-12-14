import type { GuestOauthStatus } from "@/lib/guests/oauth";
import type { InstalledGuest } from "@/lib/guests/types";

export const GUEST_INTEGRATIONS_WIDTH = 640;

const approved = { requested: [], granted: [] };

export const guestIntegrationGuests: InstalledGuest[] = [
  {
    id: "acme-docs",
    name: "Acme Docs",
    icon: "book",
    capabilities: approved,
    source: "path",
    integration: { name: "Acme Docs", description: "Search and cite the team's documentation.", auth: "oauth" },
  },
  {
    id: "issue-desk",
    name: "Issue Desk",
    icon: "survey",
    capabilities: approved,
    source: "path",
    integration: {
      name: "Issue Desk",
      description: "Read and update tickets from a self-hosted desk.",
      auth: "token",
      token: { scheme: "basic", usernameLabel: "Desk login" },
      settings: [{ id: "baseUrl", label: "Desk address" }, { id: "apiKey", label: "Signing key", secret: true }],
    },
  },
  {
    id: "bundled-helper",
    name: "Bundled helper",
    icon: "tools",
    capabilities: approved,
    source: "bundled",
    integration: { name: "Bundled helper", description: "Never listed.", auth: "token" },
  },
];

export const guestIntegrationStatuses: ReadonlyMap<string, GuestOauthStatus> = new Map<string, GuestOauthStatus>([
  ["acme-docs", { connection: { connected: true, account: "dev@acme.test" }, settings: {}, secretsSet: [], hasClient: true, redirectUri: "http://127.0.0.1:3000/api/guests/acme-docs/oauth/callback" }],
  ["issue-desk", { connection: { connected: false, account: "" }, settings: { baseUrl: "https://desk.acme.test" }, secretsSet: ["apiKey"], hasClient: false, redirectUri: "" }],
]);

export const guestIntegrationDirections = ["ltr", "rtl"] as const;
