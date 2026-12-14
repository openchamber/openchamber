import type { SavedWorkflowWebhook as WebhookView, WebhookTrigger } from "@/lib/workflows/api";

type Frame = { id: string; width: number; direction: "ltr" | "rtl" };

export type WebhookTriggerLineState = Frame & { trigger: WebhookTrigger };
export type WebhookWarningState = Frame & { trigger: WebhookTrigger };
export type SavedWorkflowWebhookState = Frame & { name: string; trigger: WebhookTrigger; webhook: WebhookView | null };

const github: WebhookTrigger = { webhook: "github", events: ["pull_request.opened"] };
const githubReadOnly: WebhookTrigger = { webhook: "github", events: ["pull_request.opened", "issues.opened"], readOnly: true };
const generic: WebhookTrigger = { webhook: "generic" };
const gitlab: WebhookTrigger = { webhook: "gitlab" };
const stripe: WebhookTrigger = { webhook: "stripe", events: ["checkout.session.completed"] };
const manyEvents: WebhookTrigger = {
  webhook: "github",
  events: ["pull_request.opened", "pull_request.synchronize", "pull_request.closed", "issues.opened", "issue_comment.created"],
};

export const webhookTriggerLineStates: readonly WebhookTriggerLineState[] = [
  { id: "saved-workflow-webhook-trigger-events", width: 360, direction: "ltr", trigger: github },
  { id: "saved-workflow-webhook-trigger-read-only", width: 360, direction: "ltr", trigger: githubReadOnly },
  { id: "saved-workflow-webhook-trigger-generic", width: 360, direction: "ltr", trigger: generic },
  { id: "saved-workflow-webhook-trigger-service", width: 360, direction: "ltr", trigger: gitlab },
  { id: "saved-workflow-webhook-trigger-long", width: 360, direction: "ltr", trigger: manyEvents },
  { id: "saved-workflow-webhook-trigger-narrow", width: 160, direction: "ltr", trigger: githubReadOnly },
  { id: "saved-workflow-webhook-trigger-rtl", width: 360, direction: "rtl", trigger: githubReadOnly },
];

export const webhookWarningStates: readonly WebhookWarningState[] = [
  { id: "saved-workflow-webhook-warning-service", width: 360, direction: "ltr", trigger: github },
  { id: "saved-workflow-webhook-warning-service-read-only", width: 360, direction: "ltr", trigger: githubReadOnly },
  { id: "saved-workflow-webhook-warning-any", width: 360, direction: "ltr", trigger: generic },
  { id: "saved-workflow-webhook-warning-any-read-only", width: 360, direction: "ltr", trigger: { webhook: "generic", readOnly: true } },
  { id: "saved-workflow-webhook-warning-narrow", width: 160, direction: "ltr", trigger: github },
  { id: "saved-workflow-webhook-warning-rtl", width: 360, direction: "rtl", trigger: github },
];

const AT = 1_765_000_000_000;

const webhook = (overrides: Partial<WebhookView>): WebhookView => ({
  provider: "github",
  relayUrl: "https://relay.openchamber.dev/hook/9f2c1e7a4b6d8f0a3c5e",
  directPath: "/api/openchamber/workflows/webhook/9f2c1e7a4b6d8f0a3c5e",
  secret: "whsec_4c9a1f7e2b8d6a3f",
  secretFromService: false,
  readOnly: false,
  github: null,
  blocked: false,
  relayError: null,
  log: [],
  ...overrides,
});

const log: WebhookView["log"] = [
  { at: AT, outcome: "started", event: "pull_request.opened" },
  { at: AT - 3_600_000, outcome: "refused", reason: "bad signature" },
  { at: AT - 7_200_000, outcome: "rate-limited", event: "issues.opened", reason: "5 in a minute" },
  { at: AT - 86_400_000, outcome: "custom-outcome" },
];

export const savedWorkflowWebhookStates: readonly SavedWorkflowWebhookState[] = [
  { id: "saved-workflow-webhook-not-yet", width: 420, direction: "ltr", name: "triage", trigger: github, webhook: null },
  { id: "saved-workflow-webhook-blocked", width: 420, direction: "ltr", name: "triage", trigger: github, webhook: webhook({ blocked: true }) },
  { id: "saved-workflow-webhook-relay", width: 420, direction: "ltr", name: "triage", trigger: github, webhook: webhook({ log }) },
  {
    id: "saved-workflow-webhook-registered", width: 420, direction: "ltr", name: "triage", trigger: github,
    webhook: webhook({ github: "openchamber/openchamber", log }),
  },
  {
    id: "saved-workflow-webhook-no-relay", width: 420, direction: "ltr", name: "triage", trigger: github,
    webhook: webhook({ relayUrl: null }),
  },
  {
    id: "saved-workflow-webhook-generic", width: 420, direction: "ltr", name: "any-hook", trigger: generic,
    webhook: webhook({ provider: null, secret: null }),
  },
  {
    id: "saved-workflow-webhook-secret-needed", width: 420, direction: "ltr", name: "payments", trigger: stripe,
    webhook: webhook({ provider: "stripe", secret: null, secretFromService: true }),
  },
  {
    id: "saved-workflow-webhook-secret-pasted", width: 420, direction: "ltr", name: "payments", trigger: stripe,
    webhook: webhook({ provider: "stripe", secretFromService: true }),
  },
  {
    id: "saved-workflow-webhook-relay-error", width: 420, direction: "ltr", name: "triage", trigger: gitlab,
    webhook: webhook({ provider: "gitlab", relayError: "connect ETIMEDOUT 203.0.113.7:443 after three attempts over the last ten minutes" }),
  },
  { id: "saved-workflow-webhook-narrow", width: 240, direction: "ltr", name: "triage", trigger: github, webhook: webhook({ github: "openchamber/openchamber", log }) },
  { id: "saved-workflow-webhook-rtl", width: 420, direction: "rtl", name: "triage", trigger: github, webhook: webhook({ log }) },
];
