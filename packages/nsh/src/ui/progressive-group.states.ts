import type { TurnActivityRecord } from "@/components/chat/lib/turns/types";

export const PROGRESSIVE_DIRECTORY = "/Users/dev/app";

export type ProgressiveActivitySpec = {
  id: string;
  input: Record<string, string | number>;
  running?: boolean;
  description?: string;
  filePath?: string;
  offset?: number;
};

export type ProgressiveGroupState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  toolName: string;
  activities: readonly ProgressiveActivitySpec[];
};

export const progressiveActivity = (toolName: string, spec: ProgressiveActivitySpec): TurnActivityRecord => ({
  id: spec.id,
  turnId: "turn-1",
  messageId: "msg-1",
  partIndex: 0,
  kind: "tool",
  endedAt: spec.running ? undefined : 2,
  part: {
    id: `part-${spec.id}`,
    sessionID: "ses_1",
    messageID: "msg-1",
    type: "tool",
    callID: `call-${spec.id}`,
    tool: toolName,
    state: spec.running
      ? { status: "running", input: spec.input, time: { start: 1 } }
      : { status: "completed", input: spec.input, output: "", time: { start: 1, end: 2 } },
  },
});

export const progressiveGroupStates: readonly ProgressiveGroupState[] = [
  {
    id: "progressive-group-read", width: 560, direction: "ltr", toolName: "read",
    activities: [
      { id: "r1", input: { filePath: "/Users/dev/app/src/components/Composer.tsx" }, filePath: "/Users/dev/app/src/components/Composer.tsx", description: "Composer.tsx" },
      { id: "r2", input: { filePath: "/Users/dev/app/README.md", offset: 40 }, filePath: "/Users/dev/app/README.md", offset: 40, description: "README.md" },
    ],
  },
  {
    id: "progressive-group-grep", width: 560, direction: "ltr", toolName: "grep",
    activities: [{ id: "g1", input: { pattern: "useComposerFocus" }, description: "useComposerFocus" }],
  },
  {
    id: "progressive-group-running", width: 560, direction: "ltr", toolName: "bash",
    activities: [{ id: "b1", input: { command: "bun run verify", description: "Run the verification suite" }, running: true, description: "Run the verification suite" }],
  },
  {
    id: "progressive-group-narrow", width: 220, direction: "ltr", toolName: "read",
    activities: [{ id: "r3", input: { filePath: "/Users/dev/app/packages/ui/src/components/chat/message/parts/ProgressiveGroup.tsx" }, filePath: "/Users/dev/app/packages/ui/src/components/chat/message/parts/ProgressiveGroup.tsx", description: "ProgressiveGroup.tsx" }],
  },
  {
    id: "progressive-group-rtl", width: 560, direction: "rtl", toolName: "grep",
    activities: [{ id: "g2", input: { pattern: "focus" }, description: "focus" }],
  },
];
