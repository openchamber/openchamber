import { describe, expect, test } from "bun:test";
import { toShellRow, toSubagentToolPart } from "@/components/chat/message/timelineNoticeToolParts";

const shell = (fields) => toShellRow({ id: "m", sessionID: "s", role: "shell", shellID: "sh", command: "ls", time: { created: 1, completed: 5 }, ...fields });
const report = { id: "n", sessionID: "s", role: "synthetic", text: "", time: { created: 9 } };
const run = (state) => toSubagentToolPart(report, { childSessionID: "c", agent: "explore", state, description: "Look", output: "out", reportedAt: 9 }, 2);

describe("toShellRow", () => {
  test("running", () => expect(shell({ status: "running", output: { output: "a" }, time: { created: 1 } })));
  test("finished", () => expect(shell({ status: "exited", exit: 0, output: { output: "a\nb" } })));
  test("failed with a last line", () => expect(shell({ status: "exited", exit: 2, output: { output: "a\nboom\n" } })));
  test("failed with cut output", () => expect(shell({ status: "exited", exit: 2, output: { output: "a\nboom", truncated: true } })));
  test("killed by a signal", () => expect(shell({ status: "killed", signal: "SIGTERM" })));
  test("timed out", () => expect(shell({ status: "timeout" })));
});

describe("toSubagentToolPart", () => {
  for (const state of ["running", "completed", "error", "cancelled"]) test(state, () => expect(run(state)));
  test("no agent", () => expect(toSubagentToolPart(report, { childSessionID: "c", state: "completed", output: "", reportedAt: 9 }, 2)));
});
