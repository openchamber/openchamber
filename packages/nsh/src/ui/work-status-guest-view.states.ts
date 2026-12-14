import type { GuestStatusRow, GuestStatusView } from "@openchamber/sdk";
import type { GuestStatusViewFailure } from "@/lib/guests/status-view";

export type GuestStatusViewBodyState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  touch: boolean;
  view: GuestStatusView | null;
  failure: GuestStatusViewFailure | null;
  props: {
    guestId: string;
    source: { path: string; interval: number };
    directory: string | null;
    sessionId: string | null;
  };
};

const MEMORY = [312, 340, 338, 402, 455, 431, 498, 520, 506, 611, 640, 702, 688, 734, 790, 812];

const FULL_ROWS: GuestStatusRow[] = [
  { kind: "line", id: "cpu", label: "CPU", icon: "server", content: { kind: "bar", value: 25, tone: "info" }, value: "25%" },
  {
    kind: "line",
    id: "memory",
    label: "Memory",
    content: { kind: "chart", values: MEMORY.map((mb) => mb * 1024 * 1024), unit: "bytes", step: 2, tone: "success" },
    value: "812 MB",
    tooltip: "Resident memory of the dev servers",
  },
  {
    kind: "line",
    id: "servers",
    label: "Dev servers",
    content: {
      kind: "chips",
      chips: [
        { id: "p5173", label: ":5173", url: "http://localhost:5173" },
        { id: "p3000", label: ":3000", tone: "warning" },
        { id: "p8080", label: ":8080", tone: "muted" },
      ],
    },
  },
  { kind: "line", id: "branch", label: "Branch", content: { kind: "text", text: "feature/status-view", tone: "muted" } },
  {
    kind: "line",
    id: "mode",
    label: "Mode",
    content: {
      kind: "segmented",
      id: "mode",
      label: "Mode",
      value: "dev",
      options: [
        { value: "dev", label: "Dev" },
        { value: "prod", label: "Prod" },
      ],
    },
  },
  {
    kind: "line",
    id: "web",
    label: "web",
    dot: "success",
    badge: { label: "ready", tone: "success" },
    tooltip: "Web server on port 5173",
    actions: [
      { kind: "button", id: "stop-web", label: "Stop", confirm: "Stop web?", variant: "outline" },
      { kind: "switch", id: "watch", label: "Watch", checked: true },
    ],
  },
  {
    kind: "line",
    id: "db",
    label: "db",
    dot: "error",
    value: "down",
    valueTone: "error",
    actions: [
      {
        kind: "select",
        id: "db-env",
        label: "Environment",
        value: "local",
        options: [
          { value: "local", label: "Local" },
          { value: "staging", label: "Staging" },
        ],
      },
    ],
  },
  { kind: "note", id: "hint", text: "Compose file found." },
  { kind: "note", id: "warn", text: "Two services restarted in the last minute.", tone: "warning" },
];

const FULL: GuestStatusView = {
  rows: FULL_ROWS,
  controls: [{ kind: "button", id: "refresh", label: "Refresh" }],
  summary: "2 services",
};

const DISABLED: GuestStatusView = {
  rows: [
    {
      kind: "line",
      id: "mode",
      label: "Mode",
      content: {
        kind: "segmented",
        id: "mode",
        label: "Mode",
        value: "prod",
        disabled: true,
        options: [
          { value: "dev", label: "Dev" },
          { value: "prod", label: "Prod" },
        ],
      },
    },
    {
      kind: "line",
      id: "web",
      label: "web",
      dot: "muted",
      badge: { label: "stopped" },
      actions: [
        { kind: "button", id: "start-web", label: "Start", disabled: true },
        { kind: "switch", id: "watch", label: "Watch", checked: false, disabled: true },
      ],
    },
    {
      kind: "line",
      id: "db",
      label: "db",
      actions: [
        {
          kind: "select",
          id: "db-env",
          label: "Environment",
          value: "staging",
          disabled: true,
          options: [
            { value: "local", label: "Local" },
            { value: "staging", label: "Staging" },
          ],
        },
        { kind: "button", id: "reset-db", label: "Reset", variant: "destructive", confirm: "Reset the database?" },
      ],
    },
    { kind: "note", id: "info", text: "Services are paused while the project builds.", tone: "info" },
    { kind: "note", id: "error", text: "The database container exited with code 137.", tone: "error" },
  ],
};

const LONG: GuestStatusView = {
  rows: [
    {
      kind: "line",
      id: "queue",
      label: "Background indexing queue for the whole workspace",
      content: { kind: "text", text: "Indexing packages/ui/src/components/chat/work-status and 1,284 other folders", tone: "accent" },
    },
    {
      kind: "line",
      id: "disk",
      label: "Disk usage of build caches",
      content: { kind: "bar", value: 92, tone: "error" },
      value: "92% of 512 GB",
      valueTone: "warning",
    },
    {
      kind: "line",
      id: "hosts",
      label: "Exposed hosts",
      content: {
        kind: "chips",
        chips: [
          { id: "h1", label: "storybook.local.openchamber.test", url: "http://storybook.local.openchamber.test", tone: "info" },
          { id: "h2", label: "api.local.openchamber.test", tone: "accent" },
          { id: "h3", label: "docs.local.openchamber.test", tone: "error" },
        ],
      },
    },
    {
      kind: "line",
      id: "watcher",
      label: "File watcher for the monorepo",
      badge: { label: "degraded", tone: "warning" },
      actions: [{ kind: "button", id: "restart-watcher", label: "Restart the watcher now", confirm: "Restart the file watcher?" }],
    },
    {
      kind: "note",
      id: "long-note",
      text: "The status service answers slowly because the machine is under heavy load; numbers can lag a few seconds behind what the processes report.",
    },
  ],
};

const RTL: GuestStatusView = {
  rows: [
    { kind: "line", id: "cpu", label: "المعالج", icon: "server", content: { kind: "bar", value: 60, tone: "warning" }, value: "60%" },
    {
      kind: "line",
      id: "servers",
      label: "الخوادم",
      content: { kind: "chips", chips: [{ id: "p5173", label: ":5173", url: "http://localhost:5173" }, { id: "p3000", label: "جاهز", tone: "success" }] },
    },
    {
      kind: "line",
      id: "web",
      label: "الويب",
      dot: "success",
      badge: { label: "يعمل", tone: "success" },
      actions: [{ kind: "switch", id: "watch", label: "مراقبة", checked: true }],
    },
    { kind: "note", id: "hint", text: "تم العثور على ملف التكوين." },
  ],
};

const SOURCE = { path: "/status", interval: 60_000 };

const state = (
  id: string,
  view: GuestStatusView | null,
  failure: GuestStatusViewFailure | null,
  extra: Partial<Pick<GuestStatusViewBodyState, "width" | "direction" | "touch">> & { interval?: number } = {},
): GuestStatusViewBodyState => ({
  id,
  width: extra.width ?? 360,
  direction: extra.direction ?? "ltr",
  touch: extra.touch ?? false,
  view,
  failure,
  props: {
    guestId: id,
    source: { ...SOURCE, interval: extra.interval ?? SOURCE.interval },
    directory: "/workspace/openchamber",
    sessionId: "ses_status",
  },
});

export const workStatusGuestViewStates: readonly GuestStatusViewBodyState[] = [
  state("guest-view-reading", null, null),
  state("guest-view-unreachable", null, "unreachable"),
  state("guest-view-invalid", null, "invalid"),
  state("guest-view-empty", { rows: [] }, null),
  state("guest-view-full", FULL, null),
  state("guest-view-stale", FULL, "unreachable", { interval: 50 }),
  state("guest-view-disabled", DISABLED, null),
  state("guest-view-long", LONG, null),
  state("guest-view-touch", FULL, null, { touch: true }),
  state("guest-view-narrow", FULL, null, { width: 220 }),
  state("guest-view-rtl", RTL, null, { direction: "rtl" }),
  state("guest-view-rtl-empty", { rows: [] }, null, { direction: "rtl" }),
];
