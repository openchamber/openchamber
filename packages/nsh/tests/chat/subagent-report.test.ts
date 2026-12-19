import { expect, test } from "nsh/test";

import { subagentReport } from "../../src/chat/subagent-report";

const block = '```openui-lang\nroot = Stack([t])\nt = Text("Hi")\n```';

test("a subagent's envelope goes, its report stays", () => {
  expect(subagentReport(`<subagent sessionID="ses_1" state="completed">\nFound:\n\n${block}\n</subagent>`)).toBe(`Found:\n\n${block}`);
  expect(subagentReport('<background-result kind="subagent" sessionID="ses_1">\nDone\n</background-result>')).toBe("Done");
  expect(subagentReport("<task id=\"1\">\n<task_result>\nOld report\n</task_result>\n</task>")).toBe("Old report");
  expect(subagentReport('Report\n\n<task_metadata>\n{"sessionID":"ses_1"}\n</task_metadata>')).toBe("Report");
});

test("text that only mentions an envelope stays whole", () => {
  const text = 'It wrote <subagent state="completed">x</subagent> in the log.';
  expect(subagentReport(text)).toBe(text);
  expect(subagentReport('<background-result kind="shell">\nls\n</background-result>')).toBe('<background-result kind="shell">\nls\n</background-result>');
});
