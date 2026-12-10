import { describe, expect, test } from "bun:test";
import { wrapSystemReminder } from "@/lib/systemReminder";

describe("wrapSystemReminder", () => {
  test("empty and whitespace", () => {
    expect([wrapSystemReminder(""), wrapSystemReminder(`   
	 `)]);
  });
  test("plain text is wrapped and trimmed", () => {
    expect([wrapSystemReminder("hello"), wrapSystemReminder(`  multi
line  
`)]);
  });
  test("already wrapped", () => {
    expect([
      wrapSystemReminder(`<system-reminder>
x
</system-reminder>`),
      wrapSystemReminder("  <system-reminder>x</system-reminder>  "),
      wrapSystemReminder("<system-reminder></system-reminder>")
    ]);
  });
  test("only one tag present", () => {
    expect([
      wrapSystemReminder("<system-reminder> open only"),
      wrapSystemReminder("close only </system-reminder>"),
      wrapSystemReminder("<SYSTEM-REMINDER>x</SYSTEM-REMINDER>")
    ]);
  });
  test("unicode", () => {
    expect(wrapSystemReminder("нагадування \uD83D\uDE42"));
  });
});
