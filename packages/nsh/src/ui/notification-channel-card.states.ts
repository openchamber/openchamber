import type { NotificationChannel } from "@/lib/notifications/channels";

export type NotificationChannelCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  channel: NotificationChannel;
};

const SLACK: NotificationChannel = {
  providerId: "ext-slack-bridge",
  guestId: "slack-bridge",
  name: "Slack Bridge",
  channel: {
    label: "Slack",
    instances: { kind: "fixed", origin: "https://slack.com" },
    token: { scheme: "bearer", username: false, scopes: ["chat:write"], createPath: "/apps" },
  },
  account: null,
};

const MATRIX: NotificationChannel = {
  providerId: "ext-matrix-bridge",
  guestId: "matrix-bridge",
  name: "Matrix Bridge",
  channel: {
    label: "Matrix",
    instances: { kind: "user", label: "Homeserver", placeholder: "https://matrix.example.org" },
    token: { scheme: "bearer", username: false, scopes: [], createPath: "/_matrix/tokens" },
  },
  account: null,
};

const JIRA: NotificationChannel = {
  providerId: "ext-jira-bridge",
  guestId: "jira-bridge",
  name: "Jira Bridge",
  channel: {
    label: "Jira",
    instances: { kind: "fixed", origin: "https://example.atlassian.net" },
    token: { scheme: "basic", username: true, scopes: [] },
  },
  account: null,
};

const connectedTo = (channel: NotificationChannel, status: "valid" | "invalid", invalidReason?: string): NotificationChannel => ({
  ...channel,
  account: {
    instance: channel.channel.instances.kind === "fixed" ? channel.channel.instances.origin : "https://matrix.example.org",
    account: invalidReason
      ? { id: "U024BE7LH", login: "dev", name: "Dev Team", connectedAt: 0, status, invalidReason }
      : { id: "U024BE7LH", login: "dev", name: "Dev Team", connectedAt: 0, status },
  },
});

export const notificationChannelCardStates: readonly NotificationChannelCardState[] = [
  { id: "notification-channel-card-fixed", width: 560, direction: "ltr", channel: SLACK },
  { id: "notification-channel-card-user-instance", width: 560, direction: "ltr", channel: MATRIX },
  { id: "notification-channel-card-username", width: 560, direction: "ltr", channel: JIRA },
  { id: "notification-channel-card-connected", width: 560, direction: "ltr", channel: connectedTo(SLACK, "valid") },
  { id: "notification-channel-card-invalid", width: 560, direction: "ltr", channel: connectedTo(MATRIX, "invalid") },
  { id: "notification-channel-card-moved", width: 560, direction: "ltr", channel: connectedTo(SLACK, "invalid", "instance-changed") },
  { id: "notification-channel-card-narrow", width: 280, direction: "ltr", channel: connectedTo(SLACK, "valid") },
  { id: "notification-channel-card-rtl", width: 560, direction: "rtl", channel: MATRIX },
];
