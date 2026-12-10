import { describe, expect, test } from "bun:test";
import { opencodeNamespaceTool } from "@/lib/opencode/opencode-namespace-tools";
const run = (names) => names.map((name) => [name, opencodeNamespaceTool(name)]);

describe("opencodeNamespaceTool", () => {
  test("undefined and empty", () => {
    expect(run([undefined, "", "   "]));
  });
  test("bare names", () => {
    expect(run(["session_rename", "worktree_list", "models", "artifact_delete", "automation_resume"]));
  });
  test("opencode_ prefix", () => {
    expect(run(["opencode_session_rename", "opencode_models", "opencode_schedule_create"]));
  });
  test("dotted Code Mode names", () => {
    expect(run(["opencode.session.rename", "automation.list", "opencode.worktree.remove", "opencode.models"]));
  });
  test("case and whitespace", () => {
    expect(run(["  OpenCode_Session_Move  ", "WORKTREE_CREATE"]));
  });
  test("call index suffix", () => {
    expect(run(["session_rename:3", "opencode.session.rename:12", "models:abc"]));
  });
  test("namespaced via last segment", () => {
    expect(run(["mcp.server.models", "foo.list_mcp_resources", "x.y.read_mcp_resource"]));
  });
  test("not opencode tools", () => {
    expect(run(["read", "bash", "opencode_read", "session", "opencode_", "opencode.", "session-rename", "rename"]));
  });
  test("double prefix", () => {
    expect(run(["opencode_opencode_models"]));
  });
});
