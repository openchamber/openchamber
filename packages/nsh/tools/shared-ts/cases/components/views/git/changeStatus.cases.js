import { describe, expect, test } from "bun:test";
import { describeChange, hasUncommittedTrackedChanges, isConflictedStatusFile } from "@/components/views/git/changeStatus";
const file = (index, working_dir) => ({ path: "f", index, working_dir });

describe("isConflictedStatusFile", () => {
  test("conflict codes", () => {
    expect([file("U", " "), file(" ", "U"), file("U", "U"), file("A", "A"), file("D", "D")].map(isConflictedStatusFile));
  });
  test("non-conflict codes", () => {
    expect([file("A", " "), file("D", "M"), file("M", "M"), file("?", "?"), file("", ""), file(" A", "A ")].map(isConflictedStatusFile));
  });
  test("missing fields", () => {
    expect(isConflictedStatusFile({ path: "f" }));
  });
});

describe("hasUncommittedTrackedChanges", () => {
  test("undefined and empty", () => {
    expect([hasUncommittedTrackedChanges(undefined), hasUncommittedTrackedChanges([])]);
  });
  test("only untracked", () => {
    expect(hasUncommittedTrackedChanges([file("?", "?"), file(" ", "?")]));
  });
  test("a tracked change", () => {
    expect(hasUncommittedTrackedChanges([file("?", "?"), file(" ", "M")]));
  });
});

describe("describeChange", () => {
  test("each code", () => {
    expect([file("?", "?"), file("A", " "), file("D", " "), file("R", " "), file("C", " "), file("M", " ")].map(describeChange));
  });
  test("working dir code when index is blank", () => {
    expect([file(" ", "D"), file("", "M"), file(" ", "A")].map(describeChange));
  });
  test("index wins over working dir", () => {
    expect(describeChange(file("R", "M")));
  });
  test("untracked index falls to working code", () => {
    expect(describeChange(file("?", "D")));
  });
  test("conflict", () => {
    expect([file("U", "U"), file("A", "A")].map(describeChange));
  });
  test("both blank defaults to modified", () => {
    expect(describeChange(file(" ", " ")));
  });
  test("unknown code defaults to modified", () => {
    expect(describeChange(file("T", " ")));
  });
  test("multi-character code uses first character", () => {
    expect(describeChange(file("RM", "")));
  });
});
