import { describe, expect, test } from "bun:test";
import { canChangeReferenceBase } from "@/components/references/referenceBaseChange";
const all = { branchWriteAccess: true, baseChange: true, hasContext: true, hasOnChanged: true };

describe("canChangeReferenceBase", () => {
  test("everything allowed", () => {
    expect(canChangeReferenceBase(all));
  });
  test("linked false", () => {
    expect(canChangeReferenceBase({ ...all, linked: false }));
  });
  test("linked true", () => {
    expect(canChangeReferenceBase({ ...all, linked: true }));
  });
  test("write access undefined", () => {
    expect(canChangeReferenceBase({ ...all, branchWriteAccess: undefined }));
  });
  test("write access false", () => {
    expect(canChangeReferenceBase({ ...all, branchWriteAccess: false }));
  });
  test("no base change", () => {
    expect(canChangeReferenceBase({ ...all, baseChange: false }));
  });
  test("no context", () => {
    expect(canChangeReferenceBase({ ...all, hasContext: false }));
  });
  test("no change handler", () => {
    expect(canChangeReferenceBase({ ...all, hasOnChanged: false }));
  });
});
