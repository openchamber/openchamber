import "../../src/host/install";

import { mount, View } from "nsh";

import { GitOperationStatus } from "../../src/ui/git-operation-status";
import { gitOperationStatusColumns } from "../../src/ui/git-operation-status.states";

const partial = gitOperationStatusColumns.flat().find((state) => state.id === "git-operation-status-partial")?.props.entry;
if (!partial) throw new Error("no partial state");
const entry = { ...partial, reads: partial.reads.map((read) => "error" in read.operation
  ? { ...read, operation: { ...read.operation, error: { ...read.operation.error, message: "! [rejected]\tmain\n  (non-fast-forward)" } } }
  : read) };

mount(() => (
  <View class="self-start text-[16px] leading-[1.5]" style={{ width: 390 }}>
    <GitOperationStatus testID="git" entry={entry} onRefresh={() => undefined} onCancel={() => undefined} />
  </View>
));
