import { ButtonFixture } from "./button";
import { InputFixture } from "./input";
import { DialogFixture, DialogFullFixture } from "./dialog";
import { HeapSnapshotFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./opencode-status";

export const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
]);
