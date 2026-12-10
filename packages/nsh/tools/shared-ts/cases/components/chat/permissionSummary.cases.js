import { expect, test } from "bun:test";
import { canSavePermission, describeSavePatterns } from "@/components/chat/permissionSummary";

test("an absent save list disables always, a wildcard enables an unqualified label", () => {
  expect([undefined, [], ["*"]].map(canSavePermission)).toEqual([false, false, true]);
  expect(describeSavePatterns("read", ["*", "*"])).toEqual([]);
});

test("external directory labels strip only the trailing directory glob", () => {
  const patterns = ["/work/*", "/*", "/work/nested/file"];
  expect(describeSavePatterns("external_directory", patterns)).toEqual(["/work", "/*", "/work/nested/file"]);
  expect(describeSavePatterns("read", patterns)).toEqual(patterns);
});
