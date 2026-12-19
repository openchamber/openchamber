import { describe, expect, test } from "nsh/test";

import type { GitAPI } from "@/lib/api/types";

import { hunkApplier, localDiffReader } from "../../src/app/git/diff-reads";
import { t } from "../../src/lib/i18n";

const DIRECTORY = "/work/app";
const FILE = { path: "src/a.ts", previousPath: "src/old.ts", index: " ", working_dir: "M", insertions: 2, deletions: 2, isNew: false };
const header = (version: string) => [
  "diff --git a/src/a.ts b/src/a.ts", `index ${version.repeat(40)}..${"f".repeat(40)} 100644`, "--- a/src/a.ts", "+++ b/src/a.ts", "",
].join("\n");
const FIRST = "@@ -1,2 +1,2 @@\n-one\n+ONE\n two\n";
const SECOND = "@@ -20,2 +20,2 @@\n-twenty\n+TWENTY\n next\n";
const NORMAL = `${header("a")}${FIRST}${SECOND}`;
const body = Array.from({ length: 18 }, (_, index) => ` line ${index}\n`).join("");
const whole = (version: string) => `${header(version)}@@ -1,21 +1,21 @@\n-one\n+ONE\n${body}-twenty\n+TWENTY\n next\n`;
const signal = new AbortController().signal;

const reader = (diffs: (contextLines: number | undefined) => string, calls: string[] = []) => {
  const git: Pick<GitAPI, "getGitDiff" | "getGitFileDiff"> = {
    getGitDiff: async (directory, { path, staged, contextLines, previousPath }) => {
      calls.push(`${directory}:${path}:${String(staged)}:${contextLines}:${previousPath}`);
      return { diff: diffs(contextLines), submodule: null };
    },
    getGitFileDiff: async () => { throw new Error("not asked for"); },
  };
  return localDiffReader(() => git, () => undefined);
};
const request = (options: { contextMode?: "patch" | "full"; hunkEligible?: boolean; staged?: boolean; knownPatch?: { patch: string } } = {}) => {
  const { contextMode = "patch", hunkEligible = true, staged = false, knownPatch = null } = options;
  return { directory: DIRECTORY, file: FILE, staged, contextMode, contextLines: contextMode === "full" ? 10000 : 3, hunkEligible, contentRevision: 0, knownPatch };
};

describe("the Git panel's local diff reads", () => {
  for (const staged of [false, true]) {
    test(`a ${staged ? "staged" : "working"} file's patch comes back with its lines and one patch per hunk`, async () => {
      const calls: string[] = [];
      const result = await reader(() => NORMAL, calls)(request({ staged }), signal);
      if ("failure" in result) throw new Error("the read failed");
      expect(calls).toEqual([`${DIRECTORY}:src/a.ts:${String(staged)}:3:src/old.ts`]);
      expect(result.data.fileDiff?.hunks.length).toBe(2);
      expect(result.data.fileDiff?.additionLines).toContain("TWENTY\n");
      expect(result.hunks?.anchors.map(({ index, side, lineNumber }) => [index, side, lineNumber])).toEqual([[0, "additions", 1], [1, "additions", 20]]);
      expect(result.hunks?.patchAt(0)).toBe(`${header("a")}${FIRST}`);
      expect(result.hunks?.patchAt(1)).toBe(`${header("a")}${SECOND}`);
      expect(result.hunks?.patchAt(2)).toBeNull();
    });
  }

  test("the whole file is shown while its hunks still come from the normal patch", async () => {
    const calls: string[] = [];
    const result = await reader((lines) => lines === 3 ? NORMAL : whole("a"), calls)(request({ contextMode: "full" }), signal);
    if ("failure" in result) throw new Error("the read failed");
    expect(calls.length).toBe(2);
    expect(result.data).toMatchObject({ contextMode: "full", patch: whole("a") });
    expect(result.data.fileDiff?.isPartial).toBe(false);
    expect(result.hunks?.patchAt(1)).toBe(`${header("a")}${SECOND}`);
  });

  test("a patch the row already read is not read again: the whole file takes one read, going back takes none", async () => {
    const calls: string[] = [];
    const read = reader((lines) => lines === 3 ? NORMAL : whole("a"), calls);
    const knownPatch = { patch: NORMAL };
    const full = await read(request({ contextMode: "full", knownPatch }), signal);
    if ("failure" in full) throw new Error("the read failed");
    expect(calls).toEqual([`${DIRECTORY}:src/a.ts:false:10000:src/old.ts`]);
    expect(full.hunks?.patchAt(1)).toBe(`${header("a")}${SECOND}`);
    const back = await read(request({ knownPatch }), signal);
    if ("failure" in back) throw new Error("the read failed");
    expect(calls.length).toBe(1);
    expect(back.data).toMatchObject({ contextMode: "patch", patch: NORMAL });
  });

  test("a file that changed between the two reads is refused, not given hunks of another version", async () => {
    const read = reader((lines) => lines === 3 ? NORMAL : whole("b"))(request({ contextMode: "full" }), signal);
    await expect(read).rejects.toThrow(t("diffView.hunk.unavailable"));
  });

  test("a binary file says so and has no hunk to act on; a read-only row reads once and gets no hunks", async () => {
    const binary = await reader(() => "diff --git a/src/a.ts b/src/a.ts\nBinary files a/src/a.ts and b/src/a.ts differ\n")(request(), signal);
    if ("failure" in binary) throw new Error("the read failed");
    expect(binary.data.isBinary).toBe(true);
    expect(binary.hunks?.anchors).toEqual([]);
    const calls: string[] = [];
    const plain = await reader(() => whole("a"), calls)(request({ contextMode: "full", hunkEligible: false }), signal);
    expect(calls.length).toBe(1);
    expect("hunks" in plain ? plain.hunks : undefined).toBeUndefined();
  });
});

describe("applying one hunk", () => {
  const apply = (action: "stage" | "unstage" | "discard") => ({ directory: DIRECTORY, path: FILE.path, patch: `${header("a")}${SECOND}`, action });
  const host = (calls: string[]): Pick<GitAPI, "stageGitHunk" | "unstageGitHunk" | "revertGitHunk"> => ({
    stageGitHunk: async (directory, path, patch) => { calls.push(`stage:${directory}:${path}:${patch}`); },
    unstageGitHunk: async (directory, path, patch) => { calls.push(`unstage:${directory}:${path}:${patch}`); },
    revertGitHunk: async (directory, path, patch) => { calls.push(`discard:${directory}:${path}:${patch}`); },
  });

  for (const action of ["stage", "unstage", "discard"] as const) {
    test(`${action} sends that hunk's patch and then reads the status again`, async () => {
      const calls: string[] = [];
      await hunkApplier(() => host(calls), () => "local", async (directory, path) => { calls.push(`refresh:${directory}:${path}`); })(apply(action));
      expect(calls).toEqual([`${action}:${DIRECTORY}:src/a.ts:${header("a")}${SECOND}`, `refresh:${DIRECTORY}:src/a.ts`]);
    });
  }

  test("a runtime without hunk actions says so, and a runtime switched meanwhile is not refreshed", async () => {
    await expect(hunkApplier(() => ({}), () => "local", async () => undefined)(apply("stage"))).rejects.toThrow(t("diffView.hunk.unsupported"));
    const calls: string[] = [];
    let runtime = "first";
    await hunkApplier(() => ({ stageGitHunk: async () => { runtime = "second"; } }), () => runtime, async () => { calls.push("refresh"); })(apply("stage"));
    expect(calls).toEqual([]);
  });
});
