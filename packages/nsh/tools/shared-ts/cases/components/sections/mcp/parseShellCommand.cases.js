import { describe, expect, test } from "bun:test";
import { parseShellCommand } from "@/components/sections/mcp/parseShellCommand";

describe("parseShellCommand", () => {
  test("empty", () => {
    expect(parseShellCommand(""));
  });
  test("only whitespace", () => {
    expect(parseShellCommand("   \t  "));
  });
  test("simple words", () => {
    expect(parseShellCommand("npx -y @modelcontextprotocol/server"));
  });
  test("multiple spaces and tabs", () => {
    expect(parseShellCommand("  a \t b\t\tc  "));
  });
  test("double quoted with space", () => {
    expect(parseShellCommand('node "my script.js" --flag'));
  });
  test("single quoted with space", () => {
    expect(parseShellCommand("echo 'hello world'"));
  });
  test("single quote inside double", () => {
    expect(parseShellCommand(`say "it's ok"`));
  });
  test("double quote inside single", () => {
    expect(parseShellCommand(`say 'a "b" c'`));
  });
  test("empty quotes dropped", () => {
    expect(parseShellCommand(`a "" '' b`));
  });
  test("adjacent quoted parts join", () => {
    expect(parseShellCommand(`--opt="a b"'c d'e`));
  });
  test("unterminated quote", () => {
    expect(parseShellCommand(`run "unterminated arg`));
  });
  test("backslash is literal", () => {
    expect(parseShellCommand(`a\\ b "c\\"d"`));
  });
  test("newline is not a separator", () => {
    expect(parseShellCommand(`a
b c`));
  });
  test("windows path", () => {
    expect(parseShellCommand(`"C:\\Program Files\\node.exe" server.js`));
  });
  test("unicode", () => {
    expect(parseShellCommand("echo привіт \uD83D\uDC4B 'emoji \uD83D\uDE80'"));
  });
});
