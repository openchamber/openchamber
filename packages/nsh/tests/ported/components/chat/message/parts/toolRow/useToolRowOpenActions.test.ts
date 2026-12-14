import { describe, expect, test } from "nsh/test";

import type { ToolInput, ToolPart } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { createToolRowOpenActions } from "../../../../../../../src/ported/components/chat/message/parts/toolRow/useToolRowOpenActions";
import type { ToolRowDiffUtils, ToolRowRuntime } from "../../../../../../../src/ported/components/chat/message/parts/toolRow/useToolRowOpenActions";

const directory = "/repo";

function toolPart(tool: string, input: ToolInput): ToolPart {
  return {
    id: "part-1",
    sessionID: "session-1",
    messageID: "message-1",
    type: "tool",
    callID: "call-1",
    tool,
    state: { status: "completed", input, output: "", time: { start: 0, end: 1 } },
  };
}

function editorRuntime(isVSCode = false) {
  const files: Array<[string, number | undefined]> = [];
  const diffs: Array<[string, string, string | undefined, { line?: number; patch?: string } | undefined]> = [];
  const runtime: ToolRowRuntime = {
    runtime: { isVSCode },
    editor: {
      openFile: async (path, line) => { files.push([path, line]); },
      openDiff: async (original, modified, label, options) => { diffs.push([original, modified, label, options]); },
    },
  };
  return { runtime, files, diffs };
}

function diffUtils(opened: string[] = []): ToolRowDiffUtils {
  return {
    resolveToolQuickOpenTarget: (_tool, input) => input?.filePath === "src/a.ts" ? { filePath: "src/a.ts", line: 3, patch: "@@" } : null,
    getPrimaryToolPath: () => "src/patched.ts",
    getPrimaryDiffFromMetadata: () => "@@ -9 +9 @@",
    getFirstChangedLineFromMetadata: () => 9,
    getApplyPatchFilePath: () => "/repo/src/patched.ts",
    openApplyPatchFileInEditor: ({ diffLabel }) => {
      opened.push(diffLabel);
      return true;
    },
  };
}

function setup(tool: string, input: ToolInput, runtime: ToolRowRuntime | null, isTaskTool = false, toolDiffUtils?: ToolRowDiffUtils) {
  const toggled: string[] = [];
  const stopped: string[] = [];
  const actions = createToolRowOpenActions({
    part: toolPart(tool, input),
    normalizedPartTool: tool,
    input,
    metadata: undefined,
    currentDirectory: directory,
    isTaskTool,
    onToggle: (id) => toggled.push(id),
    toolDiffUtils,
  }, runtime, null);
  const event = { stopPropagation: () => { stopped.push(tool); } };
  return { actions, toggled, stopped, event };
}

describe("createToolRowOpenActions", () => {
  test("a task row and a runtime without an editor toggle the row instead of opening a file", () => {
    const task = setup("task", { filePath: "src/a.ts" }, editorRuntime().runtime, true);
    task.actions.handleMainRowClick({ selectedText: "" }, task.event);
    expect(task.toggled).toEqual(["part-1"]);

    const noEditor = setup("edit", { filePath: "src/a.ts" }, { runtime: { isVSCode: false } });
    noEditor.actions.handleMainRowClick({ selectedText: "" }, noEditor.event);
    expect(noEditor.toggled).toEqual(["part-1"]);
    expect(noEditor.stopped).toEqual([]);
  });

  test("an edit row opens its file at the absolute path and stops the press", () => {
    const { runtime, files } = editorRuntime();
    const row = setup("edit", { filePath: "src/a.ts" }, runtime);
    row.actions.handleMainRowClick({ selectedText: "" }, row.event);
    expect(files).toEqual([["/repo/src/a.ts", undefined]]);
    expect(row.stopped).toEqual(["edit"]);
    expect(row.toggled).toEqual([]);
  });

  test("a write row opens the path from its input", () => {
    const { runtime, files } = editorRuntime();
    const row = setup("write", { filePath: "notes/todo.md" }, runtime);
    row.actions.handleMainRowClick({ selectedText: "" }, row.event);
    expect(files).toEqual([["/repo/notes/todo.md", undefined]]);
  });

  test("a row without a file path toggles", () => {
    const { runtime, files } = editorRuntime();
    const row = setup("bash", { command: "ls" }, runtime);
    row.actions.handleMainRowClick({ selectedText: "" }, row.event);
    expect(files).toEqual([]);
    expect(row.toggled).toEqual(["part-1"]);
  });

  test("selected text inside the row keeps a press from opening or toggling", () => {
    const { runtime, files } = editorRuntime();
    const row = setup("edit", { filePath: "src/a.ts" }, runtime);
    row.actions.handleMainRowClick({ selectedText: "src/a" }, row.event);
    expect(files).toEqual([]);
    expect(row.toggled).toEqual([]);
  });

  test("Enter and Space on the row itself open it, other keys and keys from a child do nothing", () => {
    const { runtime, files } = editorRuntime();
    const row = setup("edit", { filePath: "src/a.ts" }, runtime);
    let prevented = 0;
    row.actions.handleMainKeyDown({ key: "a", preventDefault: () => { prevented += 1; } });
    row.actions.handleMainKeyDown({ key: "Enter", target: "child", currentTarget: "row" });
    expect(files).toEqual([]);
    row.actions.handleMainKeyDown({ key: "Enter", preventDefault: () => { prevented += 1; } });
    row.actions.handleMainKeyDown({ key: " ", preventDefault: () => { prevented += 1; } });
    expect(files).toEqual([["/repo/src/a.ts", undefined], ["/repo/src/a.ts", undefined]]);
    expect(prevented).toBe(2);
  });

  test("quick open in VS Code shows the tool's diff with a relative label", () => {
    const { runtime, diffs, files } = editorRuntime(true);
    const toggled: string[] = [];
    const actions = createToolRowOpenActions({
      part: toolPart("edit", {}),
      normalizedPartTool: "edit",
      input: {},
      metadata: undefined,
      currentDirectory: directory,
      isTaskTool: false,
      onToggle: (id) => toggled.push(id),
    }, runtime, null, { absolutePath: "/repo/src/a.ts", line: 4, toolDiff: "@@ -1 +1 @@", toolName: "edit" });
    let stopped = 0;
    actions.handleQuickOpen({ stopPropagation: () => { stopped += 1; } });
    expect(diffs).toEqual([["", "/repo/src/a.ts", "src/a.ts (changes)", { line: 4, patch: "@@ -1 +1 @@" }]]);
    expect(files).toEqual([]);
    expect(stopped).toBe(1);
  });

  test("quick open without an editor opens the file in the context panel at its line and shows the files page", () => {
    const opened: Array<[string, string, number | undefined]> = [];
    const previous = useUIStore.getState();
    useUIStore.setState({
      openContextFileAtLine: (dir, path, line) => { opened.push([dir, path, line]); },
      openContextFile: (dir, path) => { opened.push([dir, path, undefined]); },
    });
    try {
      let filesShown = 0;
      const mobile = { openFiles: () => { filesShown += 1; } };
      const at = (line: number | undefined) => createToolRowOpenActions({
        part: toolPart("read", {}),
        normalizedPartTool: "read",
        input: {},
        metadata: undefined,
        currentDirectory: directory,
        isTaskTool: false,
        onToggle: () => {},
      }, null, mobile, { absolutePath: "/repo/src/a.ts", line, toolDiff: undefined, toolName: "read" });
      at(7.6).handleQuickOpen({ stopPropagation: () => {} });
      at(undefined).handleQuickOpen({ stopPropagation: () => {} });
      expect(opened).toEqual([[directory, "/repo/src/a.ts", 7], [directory, "/repo/src/a.ts", undefined]]);
      expect(filesShown).toBe(2);
    } finally {
      useUIStore.setState({
        openContextFileAtLine: previous.openContextFileAtLine,
        openContextFile: previous.openContextFile,
      });
    }
  });

  test("an apply-patch file press stops propagation and does nothing while text is selected", () => {
    const { runtime, files, diffs } = editorRuntime();
    const row = setup("apply_patch", {}, runtime);
    row.actions.openApplyPatchFile({ filePath: "src/a.ts" }, { selectedText: "a" }, row.event);
    expect(row.stopped).toEqual(["apply_patch"]);
    expect(files).toEqual([]);
    expect(diffs).toEqual([]);
  });

  test("an apply-patch file press without an editor does nothing", () => {
    const row = setup("apply_patch", {}, { runtime: { isVSCode: false } });
    row.actions.openApplyPatchFile({ filePath: "src/a.ts" }, { selectedText: "" }, row.event);
    expect(row.stopped).toEqual([]);
  });

  test("with the diff helpers an edit row opens at its first changed line, and a patch row at its primary path", () => {
    const { runtime, files } = editorRuntime();
    const edit = setup("edit", { filePath: "src/a.ts" }, runtime, false, diffUtils());
    edit.actions.handleMainRowClick({ selectedText: "" }, edit.event);
    const patch = setup("apply_patch", {}, runtime, false, diffUtils());
    patch.actions.handleMainRowClick({ selectedText: "" }, patch.event);
    expect(files).toEqual([["/repo/src/a.ts", 9], ["/repo/src/patched.ts", 9]]);
  });

  test("without the diff helpers a patch row has no path and toggles, and quick open has no target", () => {
    const { runtime, files } = editorRuntime();
    const patch = setup("apply_patch", {}, runtime);
    patch.actions.handleMainRowClick({ selectedText: "" }, patch.event);
    expect(files).toEqual([]);
    expect(patch.toggled).toEqual(["part-1"]);
    expect(setup("edit", { filePath: "src/a.ts" }, runtime).actions.quickOpenTarget).toBeNull();
    expect(setup("edit", { filePath: "src/a.ts" }, runtime, false, diffUtils()).actions.quickOpenTarget).toEqual({
      absolutePath: "/repo/src/a.ts", line: 3, toolDiff: "@@", toolName: "edit",
    });
  });

  test("an apply-patch file press opens the file's changes with a relative label", () => {
    const opened: string[] = [];
    const { runtime } = editorRuntime();
    const row = setup("apply_patch", {}, runtime, false, diffUtils(opened));
    row.actions.openApplyPatchFile({ filePath: "src/patched.ts" }, { selectedText: "" }, row.event);
    expect(opened).toEqual(["src/patched.ts (changes)"]);
    expect(row.stopped).toEqual(["apply_patch"]);
  });
});
