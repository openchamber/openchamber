import type { ToolPart, ToolState } from "@/lib/opencode/model";

type ToolPartState = {
  id: string;
  part: ToolPart;
  width: number;
  direction: "ltr" | "rtl";
  expanded: boolean;
  mobile: boolean;
  failureReason?: string;
};

const time = { start: 1000, end: 1400 };
const completed = (input: ToolState["input"], output: string): ToolState => ({ status: "completed", input, output, time });
const invocation = (tool: string, state: ToolState, name: string, options: Partial<Omit<ToolPartState, "id" | "part">> = {}): ToolPartState => ({
  id: `tool-part-${name}`,
  part: { id: `part-${name}`, sessionID: "ses_tool_fixture", messageID: "msg_tool_fixture", type: "tool", callID: `call-${name}`, tool, state },
  width: 520,
  direction: "ltr",
  expanded: false,
  mobile: false,
  ...options,
});

export const toolPartStates = [
  invocation("read", completed({ filePath: "/workspace/src/file.ts" }, "const one = 1;"), "collapsed"),
  invocation("read", completed({ filePath: "/workspace/src/file.ts" }, "const one = 1;"), "expanded", { expanded: true }),
  invocation("read", { status: "error", input: { filePath: "/workspace/src/file.ts" }, error: "Missing fixture file", time }, "failed", { failureReason: "Missing fixture file" }),
  invocation("read", { status: "error", input: { filePath: "/workspace/src/file.ts" }, error: "Missing fixture file", time }, "failed-open", { expanded: true, failureReason: "Missing fixture file" }),
  invocation("shell", completed({ command: "printf 'fixture output'" }, "fixture output"), "shell", { expanded: true }),
  invocation("shell", { status: "running", input: { command: "printf 'fixture output'" }, time: { start: Date.now() } }, "running"),
  invocation("shell", {
    status: "completed", input: { command: "printf 'fixture output'" }, output: "",
    metadata: { status: "running", shellID: "sh_fixture" }, time,
  }, "background"),
  invocation("task", {
    status: "completed", input: { description: "Summarize the notes", prompt: "Summarize the notes", subagent_type: "general" },
    output: "Summary from child", metadata: { sessionID: "ses_fixture_child" }, time,
  }, "subagent", { expanded: true }),
  invocation("execute", {
    status: "completed", input: { code: "return await sample.list({})" }, output: '{"count":2}',
    metadata: { toolCalls: [{ tool: "sample.list", status: "completed", input: {} }, { tool: "sample.list", status: "error", input: {} }] }, time,
  }, "script", { expanded: true }),
  invocation("execute", {
    status: "completed", input: { code: "return await opencode.session_rename({title:'Fixture'})" }, output: "{}",
    metadata: { toolCalls: [{ tool: "opencode.session_rename", status: "completed", input: { title: "Fixture" } }] }, time,
  }, "named-call"),
  invocation("custom_search", completed({ query: "واجهة عربية طويلة للتأكد من عرض النص عند ضيق المساحة" }, "نتيجة من الاختبار"), "rtl", { width: 220, direction: "rtl" }),
  invocation("read", completed({ filePath: "/workspace/src/a-very-long-directory-and-file-name-for-the-narrow-preview.ts" }, "const one = 1;"), "narrow", { width: 200, mobile: true }),
];
