import type { OpenChamberEnvelope } from "@/components/chat/message/parts/openChamberToolEnvelope";
import type { ToolInput, ToolPart } from "@/lib/opencode/model";

export type OpenChamberToolOutputState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  envelope: OpenChamberEnvelope;
  input: ToolInput;
};

export const OPEN_CHAMBER_DIRECTORY = "/work/openchamber";

export const openChamberToolPart: ToolPart = {
  id: "part_openchamber",
  sessionID: "ses_openchamber",
  messageID: "msg_openchamber",
  type: "tool",
  callID: "call_openchamber",
  tool: "openchamber",
  state: { status: "completed", input: {}, output: "", time: { start: 0, end: 1 } },
};

const envelope = (action: string, data: OpenChamberEnvelope["data"]): OpenChamberEnvelope => ({ ok: true, action, data, errorMessage: undefined });

const projects = envelope("projects.list", {
  projects: [
    { id: "p1", path: "/work/openchamber", label: "openchamber" },
    { id: "p2", path: "/work/site" },
  ],
});

const memory = envelope("memory.save", { memory: { title: "Prefers Ukrainian replies", type: "preference", scope: "global" }, replaced: true });

export const openChamberToolOutputStates: readonly OpenChamberToolOutputState[] = [
  { id: "open-chamber-tool-output-projects", width: 420, direction: "ltr", envelope: projects, input: {} },
  {
    id: "open-chamber-tool-output-session-status", width: 420, direction: "ltr",
    envelope: envelope("session.status", { sessionId: "ses_child", directory: OPEN_CHAMBER_DIRECTORY, sessionStatus: { type: "busy" } }), input: {},
  },
  { id: "open-chamber-tool-output-memory", width: 420, direction: "ltr", envelope: memory, input: { body: "Reply in Ukrainian; code and commits stay in English." } },
  { id: "open-chamber-tool-output-notify", width: 420, direction: "ltr", envelope: envelope("notify.send", {}), input: { title: "Build finished", body: "All 12 packages built.\nNo warnings." } },
  { id: "open-chamber-tool-output-file", width: 420, direction: "ltr", envelope: envelope("file.open", { path: "/work/openchamber/packages/ui/src/App.tsx", opened: true }), input: {} },
  { id: "open-chamber-tool-output-scroll", width: 420, direction: "ltr", envelope: envelope("browser.scroll", { scrollY: 812.4, maxScrollY: 2400 }), input: {} },
  {
    id: "open-chamber-tool-output-workflow-check", width: 420, direction: "ltr",
    envelope: envelope("workflow.check", { name: "audit-routes", description: "Reviews every route for missing auth checks", phases: ["Find", "Audit", "Report"] }), input: {},
  },
  { id: "open-chamber-tool-output-work-name", width: 420, direction: "ltr", envelope: envelope("work.name", { title: "Sidebar scroll", named: false, branch: "fix/sidebar-scroll" }), input: {} },
  {
    id: "open-chamber-tool-output-models", width: 420, direction: "ltr",
    envelope: envelope("models.list", {
      defaultModel: "anthropic/claude-sonnet-4-5",
      defaultVariant: "high",
      defaultAgent: "build",
      favoriteModels: [{ providerID: "openai", modelID: "gpt-5" }],
      recentModels: [],
    }),
    input: {},
  },
  { id: "open-chamber-tool-output-unknown", width: 420, direction: "ltr", envelope: envelope("something.else", {}), input: {} },
  { id: "open-chamber-tool-output-narrow", width: 200, direction: "ltr", envelope: projects, input: {} },
  { id: "open-chamber-tool-output-rtl", width: 420, direction: "rtl", envelope: memory, input: { body: "يرد بالأوكرانية." } },
];
