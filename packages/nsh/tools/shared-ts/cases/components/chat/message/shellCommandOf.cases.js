import { describe, expect, test } from "bun:test";
import { shellCommandOf } from "@/components/chat/message/shellCommandOf";
const msg = (value) => shellCommandOf(value);

describe("shellCommandOf", () => {
  test("not synthetic", () => {
    expect(msg({ role: "user", text: `<background-result command="ls">
` }));
  });
  test("command attribute", () => {
    expect(msg({ role: "synthetic", text: `<background-result id="1" command="npm run build">
output` }));
  });
  test("leading whitespace and multiline command", () => {
    expect(msg({ role: "synthetic", text: `  
<background-result command="echo a &&
   echo   b">
rest` }));
  });
  test("tag without newline falls to description", () => {
    expect(msg({ role: "synthetic", text: '<background-result command="ls">', description: "  list   files " }));
  });
  test("no tag, description", () => {
    expect(msg({ role: "synthetic", text: "plain", description: `run	tests
 now` }));
  });
  test("no tag, no description", () => {
    expect(msg({ role: "synthetic", text: "plain" }));
  });
  test("empty command attribute", () => {
    expect(msg({ role: "synthetic", text: `<background-result command="">
`, description: "fallback" }));
  });
  test("other tag", () => {
    expect(msg({ role: "synthetic", text: `<background-results command="x">
`, description: "d" }));
  });
  test("unicode command", () => {
    expect(msg({ role: "synthetic", text: `<background-result command="echo привіт \uD83D\uDE80">
` }));
  });
  test("command attr before others", () => {
    expect(msg({ role: "synthetic", text: `<background-result command="a" status="done">
` }));
  });
});
