import { host, mount, Text, View } from "nsh";

import { ButtonFixture } from "./fixtures/button";
import { InputFixture } from "./fixtures/input";
import { DialogFixture, DialogFullFixture, DialogRtlFixture, DialogSheetFixture } from "./fixtures/dialog";
import { ErrorBoundaryDetailsFixture, ErrorBoundaryFixture } from "./fixtures/error-boundary";
import { HelpDialogFixture } from "./fixtures/help-dialog";
import { HeapSnapshotFixture, HeapSnapshotLocalFixture, StatusDialogEmptyFixture, StatusDialogFixture } from "./fixtures/opencode-status";
import { ChatFixture, SettingsFixture } from "./fixtures/screens";

const fixtures = new Map([
  ["button", ButtonFixture],
  ["input", InputFixture],
  ["dialog", DialogFixture],
  ["dialog-full", DialogFullFixture],
  ["dialog-sheet", DialogSheetFixture],
  ["dialog-rtl", DialogRtlFixture],
  ["error-boundary", ErrorBoundaryFixture],
  ["error-boundary-details", ErrorBoundaryDetailsFixture],
  ["heap-snapshot", HeapSnapshotFixture],
  ["help-dialog", HelpDialogFixture],
  ["heap-snapshot-local", HeapSnapshotLocalFixture],
  ["status-dialog", StatusDialogFixture],
  ["status-dialog-empty", StatusDialogEmptyFixture],
  ["chat", ChatFixture],
  ["settings", SettingsFixture],
]);

function Harness() {
  const unit = String(host.params.unit ?? "");
  const Fixture = fixtures.get(unit);
  return (
    <View class="flex-1 items-start bg-background">
      {Fixture ? <Fixture /> : <Text>{`unknown unit: ${unit}`}</Text>}
    </View>
  );
}

mount(Harness);
