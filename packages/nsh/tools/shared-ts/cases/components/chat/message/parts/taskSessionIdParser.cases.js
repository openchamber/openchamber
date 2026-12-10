import { describe, expect, test } from "bun:test";
import { readTaskTagSessionIdFromOutput } from "@/components/chat/message/parts/taskSessionIdParser";

describe("readTaskTagSessionIdFromOutput", () => {
  const outputs = [
    "",
    "no tag here",
    '<task id="ses_123">',
    'prefix <task id="ses_abc" status="done">body</task>',
    '<TASK ID="ses_upper">',
    `<task
  id="ses_newline"
  extra="1">`,
    '<task id="">',
    '<task  id="a b c">',
    "<task id=ses_unquoted>",
    '<task name="x" id="ses_late">',
    '<task id="first"> <task id="second">',
    '<task id="ses_\uD83D\uDE42">',
    '<task id="ses_x"',
    '<tasks id="ses_no">'
  ];
  for (const output of outputs) {
    test(JSON.stringify(output), () => {
      expect(readTaskTagSessionIdFromOutput(output));
    });
  }
  test("long output", () => {
    expect(readTaskTagSessionIdFromOutput(`${"x".repeat(20000)}<task id="ses_far">`));
  });
});
