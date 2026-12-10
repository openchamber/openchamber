import { describe, expect, test } from "bun:test";
import { unwrapBackgroundResult } from "@/lib/opencode/background-result";

describe("unwrapBackgroundResult", () => {
  test("background-result subagent", () => {
    expect(unwrapBackgroundResult(`<background-result kind="subagent">
hello
</background-result>`, "subagent"));
  });
  test("kind mismatch", () => {
    expect(unwrapBackgroundResult(`<background-result kind="shell">
out
</background-result>`, "subagent"));
  });
  test("codemode kind", () => {
    expect(unwrapBackgroundResult(`<background-result kind="codemode" id="1">
result
</background-result>`, "codemode"));
  });
  test("missing kind attribute", () => {
    expect(unwrapBackgroundResult(`<background-result>
x
</background-result>`, "subagent"));
  });
  test("legacy subagent and shell tags", () => {
    expect(unwrapBackgroundResult(`<subagent>
report
</subagent>`, "subagent"));
    expect(unwrapBackgroundResult(`<shell id="7">
ls output
</shell>`, "shell"));
    expect(unwrapBackgroundResult(`<shell>
ls
</shell>`, "subagent"));
  });
  test("tag case-insensitive", () => {
    expect(unwrapBackgroundResult(`<SUBAGENT>
X
</SUBAGENT>`, "subagent"));
    expect(unwrapBackgroundResult(`<Background-Result kind="shell">
Y
</Background-Result>`, "shell"));
  });
  test("surrounding whitespace and CRLF", () => {
    expect(unwrapBackgroundResult(`  
<background-result kind="shell">\r
line1\r
line2\r
</background-result>
  `, "shell"));
  });
  test("body on the same line", () => {
    expect(unwrapBackgroundResult('<background-result kind="shell">inline</background-result>', "shell"));
  });
  test("empty body", () => {
    expect(unwrapBackgroundResult('<background-result kind="shell"></background-result>', "shell"));
    expect(unwrapBackgroundResult(`<background-result kind="shell">
</background-result>`, "shell"));
  });
  test("command attribute holding a closing angle bracket", () => {
    expect(unwrapBackgroundResult(`<background-result kind="shell" command="echo a > b.txt">
done
</background-result>`, "shell"));
  });
  test("command attribute spanning lines", () => {
    expect(unwrapBackgroundResult(`<background-result kind="shell" command="a
b > c">
ok
</background-result>`, "shell"));
  });
  test("mismatched closing tag", () => {
    expect(unwrapBackgroundResult(`<subagent>
x
</shell>`, "subagent"));
  });
  test("text around the envelope", () => {
    expect(unwrapBackgroundResult(`before <background-result kind="shell">
x
</background-result>`, "shell"));
    expect(unwrapBackgroundResult(`<background-result kind="shell">
x
</background-result> after`, "shell"));
  });
  test("plain text and empty", () => {
    expect(unwrapBackgroundResult("just text", "shell"));
    expect(unwrapBackgroundResult("", "shell"));
  });
  test("nested tags inside body", () => {
    expect(unwrapBackgroundResult(`<background-result kind="subagent">
<subagent>inner</subagent>
</background-result>`, "subagent"));
  });
  test("unicode body", () => {
    expect(unwrapBackgroundResult(`<background-result kind="subagent">
Звіт \uD83D\uDE80
</background-result>`, "subagent"));
  });
  test("tag name prefix not matched", () => {
    expect(unwrapBackgroundResult(`<subagents>
x
</subagents>`, "subagent"));
  });
});
