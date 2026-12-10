import { describe, expect, test } from "bun:test";
import { mergePlanText } from "@/lib/account/planMerge";
const ok = (...lines) => ({ type: "ok", lines });
const conflict = (local, remote, base = []) => ({ type: "conflict", base, local, remote });

describe("mergePlanText", () => {
  test("no chunks", () => {
    expect(mergePlanText([], []));
  });
  test("only ok chunks", () => {
    expect(mergePlanText([ok(`a
`, `b
`), ok("c")], []));
  });
  test("conflict choose local", () => {
    expect(mergePlanText([ok(`top
`), conflict([`mine
`], [`theirs
`]), ok(`end
`)], ["local"]));
  });
  test("conflict choose remote", () => {
    expect(mergePlanText([ok(`top
`), conflict([`mine
`], [`theirs
`]), ok(`end
`)], ["remote"]));
  });
  test("conflict choose both", () => {
    expect(mergePlanText([conflict([`mine
`], [`theirs
`])], ["both"]));
  });
  test("both when local lacks trailing newline", () => {
    expect(mergePlanText([conflict(["mine"], ["theirs"])], ["both"]));
  });
  test("both when local is empty", () => {
    expect(mergePlanText([conflict([], [`theirs
`])], ["both"]));
  });
  test("missing choice returns null", () => {
    expect(mergePlanText([conflict([`a
`], [`b
`]), conflict([`c
`], [`d
`])], ["local"]));
  });
  test("undefined choice in the middle", () => {
    expect(mergePlanText([conflict([`a
`], [`b
`]), conflict([`c
`], [`d
`])], [undefined, "remote"]));
  });
  test("several conflicts", () => {
    expect(mergePlanText([conflict([`a
`], [`b
`]), ok(`mid
`), conflict([`c
`], [`d
`]), conflict(["e"], ["f"])], ["remote", "local", "both"]));
  });
  test("extra choices are ignored", () => {
    expect(mergePlanText([ok("x")], ["local", "remote"]));
  });
});
