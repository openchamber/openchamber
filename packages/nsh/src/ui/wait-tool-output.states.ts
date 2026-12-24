export type WaitToolOutputState = {
  id: string;
  body: "watched" | "started" | "listed";
  width: number;
  direction: "ltr" | "rtl";
  data: unknown;
};

export const waitToolOutputStates: readonly WaitToolOutputState[] = [
  { id: "wait-tool-output-watched", body: "watched", width: 420, direction: "ltr", data: { watching: { url: "https://github.com/acme/app/pull/42", number: 42, title: "Keep the composer focused", status: "pending" } } },
  { id: "wait-tool-output-watched-bare", body: "watched", width: 420, direction: "ltr", data: { watching: { url: "https://github.com/acme/app/pull/43" } } },
  { id: "wait-tool-output-timer", body: "started", width: 420, direction: "ltr", data: { waiting: { waitId: "w1", source: "timer", title: "Timer", args: { minutes: 10 } } } },
  { id: "wait-tool-output-script", body: "started", width: 420, direction: "ltr", data: { waiting: { waitId: "w2", source: "script", title: "Script", args: { code: "until curl -sf localhost:5173; do\n  sleep 2\ndone" } } } },
  { id: "wait-tool-output-started-pr", body: "started", width: 420, direction: "ltr", data: { watching: { url: "https://github.com/acme/app/pull/44", number: 44, title: "Bump deps", status: "passed" } } },
  {
    id: "wait-tool-output-listed", body: "listed", width: 420, direction: "ltr",
    data: {
      waiting: [
        { waitId: "w1", source: "timer", title: "Timer", args: { minutes: 5 } },
        { waitId: "w3", source: "pr", title: "#42 Keep the composer focused", label: "failed", args: { url: "https://github.com/acme/app/pull/42" } },
        { waitId: "w4", source: "linear/issue", extension: "Linear", title: "Wait for the issue to close" },
      ],
      sources: [{ source: "timer", title: "Timer" }, { source: "script", title: "Script" }, { source: "pr", title: "Pull request" }, { source: "linear/issue", extension: "Linear", title: "Issue closes" }],
    },
  },
  {
    id: "wait-tool-output-listed-pr-without-url", body: "listed", width: 420, direction: "ltr",
    data: { waiting: [{ waitId: "w7", source: "pr", title: "#51 Pull request without a link", label: "pending" }], sources: [{ source: "pr", title: "Pull request" }] },
  },
  { id: "wait-tool-output-listed-sources-only", body: "listed", width: 420, direction: "ltr", data: { waiting: [], sources: [{ source: "script", title: "Script" }, { source: "deploy/finished", extension: "Deploys", title: "Deploy finishes" }] } },
  { id: "wait-tool-output-started-pr-wait", body: "started", width: 420, direction: "ltr", data: { waiting: { waitId: "w8", source: "pr", title: "#45 Ship the reply editor", label: "open", args: { url: "https://github.com/acme/app/pull/45" } } } },
  { id: "wait-tool-output-started-pr-unknown-label", body: "started", width: 420, direction: "ltr", data: { waiting: { waitId: "w9", source: "pr", title: "#46 Label that is no status", label: "reviewing", args: { url: "https://github.com/acme/app/pull/46" } } } },
  { id: "wait-tool-output-watched-number", body: "watched", width: 420, direction: "ltr", data: { watching: { url: "https://github.com/acme/app/pull/47", number: 47, status: "waking" } } },
  {
    id: "wait-tool-output-watched-long", body: "watched", width: 240, direction: "ltr",
    data: { watching: { url: "https://github.com/acme/app/pull/48", number: 48, title: "Keep the composer focused after pasting a long block of text from another window", status: "waking" } },
  },
  { id: "wait-tool-output-listed-empty", body: "listed", width: 420, direction: "ltr", data: { waiting: [], sources: [] } },
  { id: "wait-tool-output-invalid", body: "started", width: 420, direction: "ltr", data: { nothing: true } },
  { id: "wait-tool-output-narrow", body: "listed", width: 200, direction: "ltr", data: { waiting: [{ waitId: "w5", source: "timer", title: "Timer", args: { minutes: 90 } }], sources: [{ source: "timer", title: "Timer" }] } },
  { id: "wait-tool-output-rtl", body: "started", width: 420, direction: "rtl", data: { waiting: { waitId: "w6", source: "timer", title: "Timer", args: { minutes: 10 } } } },
];
