import { describe, expect, test } from "bun:test";
import { isTerminalShell } from "@/lib/terminalShell";

describe("isTerminalShell", () => {
  test("known shells", () => {
    expect(["auto", "bash", "zsh", "sh", "fish", "pwsh", "powershell", "cmd", "dash", "ksh", "nu"].map(isTerminalShell));
  });
  test("unknown strings", () => {
    expect(["", "Bash", "tcsh", "/bin/zsh", " zsh", "nushell"].map(isTerminalShell));
  });
  test("non-strings", () => {
    expect([null, undefined, 0, true, {}, ["bash"]].map(isTerminalShell));
  });
});
