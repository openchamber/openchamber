import { ButtonFixture } from "./button";
import { InputFixture } from "./input";
import { DialogFixture, DialogFullFixture } from "./dialog";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./error-boundary";
import { HelpDialogFixture } from "./help-dialog";
import { HeapSnapshotFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./opencode-status";

export const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["help-dialog", HelpDialogFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
]);
