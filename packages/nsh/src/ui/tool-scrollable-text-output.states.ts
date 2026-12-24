import type { GuestToolRule } from "@/lib/guests/tool-presentation";
import type { ToolPart } from "@/lib/opencode/model";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    output: string;
    part: ToolPart;
    isStreaming?: boolean;
    presentation?: GuestToolRule;
    renderedOutput?: string;
    outputLanguage?: string;
    input: ToolPart["state"]["input"] | undefined;
    metadata: Extract<ToolPart["state"], { status: "completed" }>["metadata"];
  };
};

function part(tool: string): ToolPart {
  return { type: "tool", tool, id: `part-${tool}`, callID: `call-${tool}`, sessionID: "ses_preview", messageID: "msg_preview", state: { status: "completed", input: {}, output: "", time: { start: 0, end: 1 } } };
}

const rule = (output: GuestToolRule["output"]): GuestToolRule => ({ match: "guest_issue", prefix: "guest_issue", wildcard: false, guestId: "preview", linkSettings: {}, output });
const card = { ...rule("card"), card: { title: "{output.summary}", label: "{output.key}", fields: [{ label: "Owner", value: "{output.owner}" }] } } satisfies GuestToolRule;
const table = { ...rule("table"), columns: ["key", "summary"] } satisfies GuestToolRule;
const issue = '{"key":"DEMO-7","summary":"Keep the cache","owner":"Olena"}';
const rows = `[{"key":"DEMO-1","summary":"Run the checks"},${issue}]`;
const base = { part: part("guest_issue"), input: undefined, metadata: undefined };
const shell = { ...base, part: part("bash"), outputLanguage: "bash" };

export const toolScrollableTextOutputStates: readonly State[] = [
  { id: "tool-scrollable-text-output-empty", width: 360, direction: "ltr", props: { ...base, output: "", outputLanguage: "text" } },
  { id: "tool-scrollable-text-output-text", width: 360, direction: "ltr", props: { ...base, output: "Saved the report.", outputLanguage: "text" } },
  { id: "tool-scrollable-text-output-shell", width: 360, direction: "ltr", props: { ...shell, output: "printf \"done\\n\"\ndone" } },
  { id: "tool-scrollable-text-output-shell-streaming", width: 360, direction: "ltr", props: { ...shell, output: "Building packages\n", isStreaming: true, presentation: rule("markdown") } },
  { id: "tool-scrollable-text-output-shell-json", width: 360, direction: "ltr", props: { ...shell, output: issue } },
  { id: "tool-scrollable-text-output-markdown", width: 360, direction: "ltr", props: { ...base, output: "**Ready**\n\nA ~literal~ and ~~deleted~~ note.", presentation: rule("markdown"), isStreaming: true } },
  { id: "tool-scrollable-text-output-table", width: 360, direction: "ltr", props: { ...base, output: rows, presentation: table } },
  { id: "tool-scrollable-text-output-table-empty", width: 360, direction: "ltr", props: { ...base, output: "[]", presentation: table } },
  { id: "tool-scrollable-text-output-table-fallback", width: 360, direction: "ltr", props: { ...base, output: issue, presentation: table } },
  { id: "tool-scrollable-text-output-table-no-columns", width: 360, direction: "ltr", props: { ...base, output: rows, presentation: rule("table") } },
  { id: "tool-scrollable-text-output-card", width: 360, direction: "ltr", props: { ...base, output: issue, presentation: card } },
  { id: "tool-scrollable-text-output-card-list", width: 360, direction: "ltr", props: { ...base, output: rows, presentation: card } },
  { id: "tool-scrollable-text-output-card-fallback", width: 360, direction: "ltr", props: { ...base, output: '{"status":200}', presentation: card } },
  { id: "tool-scrollable-text-output-forced-text", width: 360, direction: "ltr", props: { ...base, output: issue, presentation: rule("text") } },
  { id: "tool-scrollable-text-output-forced-code", width: 360, direction: "ltr", props: { ...base, output: "const result = true;", presentation: { ...rule("code"), language: "typescript" } } },
  { id: "tool-scrollable-text-output-code-default", width: 360, direction: "ltr", props: { ...base, output: issue, presentation: rule("code") } },
  { id: "tool-scrollable-text-output-auto-json", width: 360, direction: "ltr", props: { ...base, output: issue, presentation: rule("auto") } },
  { id: "tool-scrollable-text-output-invalid-json", width: 360, direction: "ltr", props: { ...base, output: "{not a JSON value", outputLanguage: "text" } },
  { id: "tool-scrollable-text-output-narrow", width: 155, direction: "ltr", props: { ...base, output: "The recalculated report contains an exceptionally long value that wraps in a narrow tool panel.", outputLanguage: "text" } },
  { id: "tool-scrollable-text-output-rtl", width: 360, direction: "rtl", props: { ...base, output: "**Готово**\n\nتم حفظ التقرير.", presentation: rule("markdown") } },
];
