import { View } from "nsh";

import { useConfirmDialog } from "../../src/ui/confirm-dialog";
import { CONFIRM_FRAME, confirmRequest, confirmStrings } from "../../src/ui/confirm-dialog.states";
import { probe } from "../probe";

export function ConfirmDialogFixture() {
  const { confirm, dialog } = useConfirmDialog(confirmStrings, "confirm");
  let asked = 0;
  const ask = () => {
    const turn = ++asked;
    void confirm(confirmRequest).then((choice) => probe(`answer:${turn}:${choice ? "yes" : "no"}`)());
  };
  ask();
  ask();
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={CONFIRM_FRAME}>
      {dialog}
    </View>
  );
}
