import type { ToolPart } from "@/lib/opencode/model";
import type { WorkflowRun } from "@/lib/workflows/model";

export const directory = "/workspace";
export const sessionId = "ses_shown_card";
export const imagePath = `${directory}/garden-preview.png`;
const time = { start: 1, end: 10 };

export const workflowRun: WorkflowRun = {
  id: "run_shown_card", parentSessionId: sessionId, directory, name: "Garden preview",
  description: "Prepare the illustrations for the garden guide.", state: "awaiting-approval",
  attempt: 1, createdAt: 1, currentPhase: null, phases: ["Prepare", "Review"], agents: [], steps: [], questions: [], logs: [],
};

type Case = {
  id: string;
  tool: ToolPart["tool"];
  state: ToolPart["state"];
  narrow?: boolean;
  rtl?: boolean;
};

const done = (output: string, input: ToolPart["state"]["input"] = {}) => ({ status: "completed" as const, time, input, output });
const running = (input: ToolPart["state"]["input"]) => ({ status: "running" as const, time: { start: time.start }, input });

export const shownToolCardStates: readonly Case[] = [
  { id: "workflow", tool: "openchamber_workflow", state: done(JSON.stringify({ ok: true, action: "workflow.run", data: { runId: workflowRun.id } })) },
  { id: "images", tool: "openchamber_image", state: done(JSON.stringify({ ok: true, action: "image.generate", data: { images: [{ path: imagePath }] } })) },
  { id: "secret", tool: "openchamber_secret", state: running({ action: "secret.request", label: "Photo service key", reason: "The photo service needs a key to load the guide's illustrations." }) },
  { id: "secret-run", tool: "openchamber_secret", state: running({
    action: "secret.run", program: "photo-service", reason: "Load the guide's illustrations.",
    inputs: [{ env: "PHOTO_KEY", label: "Photo service key" }],
  }) },
  { id: "secret-forget", tool: "openchamber_secret", state: running({ action: "secret.forget", saved: true }) },
  { id: "page", tool: "openchamber_render", state: {
    ...done("{}", { title: "Garden preview", ui: 'root = Stack([body])\nbody = Text("A preview of the garden.")' }),
    metadata: { openchamber: { ok: true } },
  } },
  { id: "empty", tool: "openchamber_image", state: done(JSON.stringify({ ok: true, action: "image.generate", data: { images: [] } })) },
  { id: "narrow-rtl", tool: "openchamber_secret", state: running({
    action: "secret.request", label: "مفتاح خدمة الصور", reason: "تحتاج خدمة الصور إلى هذا المفتاح لعرض الرسوم التوضيحية في دليل الحديقة.",
  }), narrow: true, rtl: true },
];

export function secretFields(id: string) {
  return {
    fields: id === "secret-run" ? ["PHOTO_KEY"] : [],
    saved: id === "secret-forget" ? ["PHOTO_KEY"] : [],
    reused: [], savedGlobally: [], savedInBoth: [], canSave: false, canSaveGlobally: false,
  };
}

export function shownToolPart(state: Case): ToolPart {
  return { id: `part-${state.id}`, messageID: "msg_shown_card", callID: `call-${state.id}`, sessionID: sessionId, type: "tool", tool: state.tool, state: state.state };
}
