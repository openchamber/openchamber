import { host, signal, Text, View } from "nsh";

import { Button } from "../../src/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "../../src/ui/dialog/dialog";
import { DIALOG_FRAME, dialogStates, dialogTestIds as ids } from "../../src/ui/dialog/dialog.states";
import type { DialogState } from "../../src/ui/dialog/dialog.states";
import { Input } from "../../src/ui/input/input";
import { probe } from "../probe";

function DialogFrame(props: { state: DialogState; sheet?: boolean; rtl?: boolean }) {
  const open = signal(true);
  const name = signal("");
  const suggestionsOpen = signal(host.params.suggestions === "true");
  const dismissSuggestions = () => suggestionsOpen.set(false);
  const opened = probe(`open:${props.state.unit}`);
  const closed = probe(`close:${props.state.unit}`);
  const confirmed = probe(`confirm:${props.state.unit}`);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: DIALOG_FRAME.width, height: DIALOG_FRAME.height, direction: props.rtl ? "rtl" : "inherit" }}>
      <Dialog
        open={open()}
        onOpenChange={(next) => {
          open.set(next);
          (next ? opened : closed)();
        }}
      >
        <View accessibilityElementsHidden={open()} class="p-4 items-start">
          <DialogTrigger testID={ids.trigger} variant="outline" label={props.state.trigger} />
        </View>
        <DialogContent
          testID={ids.popup}
          backdropTestID={ids.backdrop}
          fullWindow={props.state.fullWindow}
          showCloseButton={props.state.showCloseButton}
          sheet={props.sheet}
          closeOnEscape={host.params.closeOnEscape === "false" ? false : undefined}
          onCancel={probe(`cancel:${props.state.unit}`)}
        >
          <DialogHeader testID={ids.header}>
            <DialogTitle testID={ids.title}>{props.state.title}</DialogTitle>
            <DialogDescription testID={ids.description}>{props.state.description}</DialogDescription>
          </DialogHeader>
          <Input
            testID={ids.field}
            autoFocus={props.state.autoFocusField}
            label={props.state.field.label}
            placeholder={props.state.field.placeholder}
            value={name()}
            onChange={(next) => name.set(next)}
            onEscape={suggestionsOpen() ? dismissSuggestions : undefined}
          />
          {suggestionsOpen() ? <Text>Suggested session name</Text> : null}
          <DialogFooter testID={ids.footer}>
            <Button testID={ids.cancel} variant="outline" label={props.state.cancel} onPress={() => open.set(false)} />
            <Button
              testID={ids.confirm}
              label={props.state.confirm}
              onPress={() => {
                confirmed();
                open.set(false);
              }}
            />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}

export function DialogFixture() {
  return <DialogFrame state={dialogStates.dialog} />;
}

export function DialogFullFixture() {
  return <DialogFrame state={dialogStates["dialog-full"]} />;
}

export function DialogSheetFixture() {
  return <DialogFrame state={dialogStates.dialog} sheet />;
}

export function DialogRtlFixture() {
  return <DialogFrame state={dialogStates.dialog} rtl />;
}
