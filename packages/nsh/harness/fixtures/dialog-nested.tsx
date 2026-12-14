import { signal, Text, View } from "nsh";

import { useConfirmDialog, useConfirmRequest, type ConfirmDialog } from "../../src/ui/confirm-dialog";
import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog/dialog";
import { SettingsWindow } from "../../src/ui/settings-window";
import { probe } from "../probe";

function Ask(props: { confirm: ConfirmDialog["confirm"] }) {
  const ask = () => {
    void props.confirm({ title: "Delete the list?", message: "Its sessions stay.", action: "Delete" })
      .then((choice) => probe(`answer:${choice}`)());
  };
  return <View testID="ask" role="button" accessibilityLabel="Ask" onPress={ask}><Text>Ask</Text></View>;
}

function Confirmation() {
  const { confirm, dialog } = useConfirmDialog({ cancel: "Cancel" }, "confirm");
  return <><Ask confirm={confirm} />{dialog}</>;
}

export function DialogNestedFixture() {
  const open = signal(true);
  return (
    <View testID="fixture" class="h-full w-full bg-background">
      <Dialog open={open()} onOpenChange={open.set}>
        <DialogContent testID="parent" backdropTestID="parent-backdrop">
          <DialogTitle>Lists</DialogTitle>
          <Confirmation />
        </DialogContent>
      </Dialog>
    </View>
  );
}

export function DialogNestedSettingsFixture() {
  const { confirm, renderDialog } = useConfirmRequest({ cancel: "Cancel" }, "confirm");
  const open = signal(true);
  return (
    <View testID="fixture" class="h-full w-full bg-background">
      <SettingsWindow
        open={open()}
        onOpenChange={open.set}
        testID="parent"
        settings={{ visiblePageSlugs: ["general"], settingsSlug: "general", renderPage: () => <Ask confirm={confirm} />, renderSnippetDialog: renderDialog }}
      />
    </View>
  );
}

export function DialogSiblingFixture() {
  const open = signal(true);
  return (
    <View testID="fixture" class="h-full w-full bg-background">
      <Dialog open>
        <DialogContent testID="parent"><DialogTitle>Lists</DialogTitle></DialogContent>
      </Dialog>
      <Dialog open={open()} onOpenChange={open.set}>
        <DialogContent testID="sibling" backdropTestID="sibling-backdrop"><DialogTitle>New list</DialogTitle></DialogContent>
      </Dialog>
    </View>
  );
}
