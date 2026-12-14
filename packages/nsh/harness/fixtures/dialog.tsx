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

// Where a dialog puts the focus as it opens and closes: a field outside it, an opener
// that sets it open (no trigger), a confirmation dialog (buttons only), a dialog with a
// field (none marked autoFocus) and one opened by its trigger.
function FocusCase() {
  const confirm = signal(false);
  const form = signal(false);
  const draft = signal("");
  const named = signal("");
  return (
    <View testID="fixture" class="self-start gap-2 bg-background p-4 text-foreground" style={{ width: DIALOG_FRAME.width, height: DIALOG_FRAME.height }}>
      <View testID="focus-outside" class="w-[200px]">
        <Input label="Outside" value={draft()} onChange={(next) => draft.set(next)} onBlur={probe("focus:outside-blur")} />
      </View>
      <Button testID="focus-open-confirm" variant="outline" label="Delete" onPress={() => confirm.set(true)} />
      <Button testID="focus-open-form" variant="outline" label="Rename" onPress={() => form.set(true)} />
      <Dialog open={confirm()} onOpenChange={(next) => confirm.set(next)}>
        <DialogContent testID="focus-confirm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Delete session?</DialogTitle>
            <DialogDescription>It goes to the archive.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button testID="focus-confirm-cancel" variant="outline" label="Cancel" onPress={() => { probe("focus:cancel")(); confirm.set(false); }} />
            <Button testID="focus-confirm-delete" label="Delete" onPress={() => { probe("focus:delete")(); confirm.set(false); }} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={form()} onOpenChange={(next) => form.set(next)}>
        <DialogContent testID="focus-form" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Rename session</DialogTitle>
          </DialogHeader>
          <Button testID="focus-form-help" variant="ghost" label="Help" onPress={probe("focus:help")} />
          <View testID="focus-form-name">
            <Input label="Name" value={named()} onChange={(next) => named.set(next)} />
          </View>
        </DialogContent>
      </Dialog>
      <Dialog onOpenChange={(next) => probe(`focus:trigger-${next ? "open" : "close"}`)()}>
        <DialogTrigger testID="focus-trigger" variant="outline" label="Settings" />
        <DialogContent testID="focus-triggered" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Settings</DialogTitle>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    </View>
  );
}

export function DialogFixture() {
  if (host.params.focus === "true") return <FocusCase />;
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
