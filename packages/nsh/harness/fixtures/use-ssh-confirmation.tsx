import { cleanup, host, signal, View } from "nsh";

import { showLocale, t, template } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog/dialog";
import { Input } from "../../src/ui/input/input";
import { useSshConfirmation } from "../../src/ui/use-ssh-confirmation";
import { sshConfirmationStates } from "../../src/ui/use-ssh-confirmation.states";
import type { SshConfirmationState } from "../../src/ui/use-ssh-confirmation.states";
import { probe } from "../probe";

function ConfirmationForm({ state }: { state: SshConfirmationState }) {
  const instance = signal(state.instanceId);
  const value = signal("");
  const open = signal(false);
  const answered = signal(false);
  const { confirm, dialog } = useSshConfirmation(instance, { testID: state.id, sheet: state.sheet });
  let mounted = true;
  cleanup(() => { mounted = false; });

  const ask = (source: "primary" | "secondary") => {
    const pending = confirm(state.messageKey, state.actionKey);
    if (source === "primary") {
      answered.set(false);
      open.set(Boolean(instance()));
    }
    void pending.then((choice) => {
      probe(`${source}:${choice}`)();
      if (source === "primary" && mounted) {
        open.set(false);
        answered.set(true);
      }
    });
  };
  cleanup(host.on("ssh-confirmation:ask", () => ask("secondary")));
  cleanup(host.on("ssh-confirmation:switch", () => instance.set("second")));
  if (state.initiallyOpen) ask("primary");

  const form = () => (
    <View class="gap-2 items-start" accessibilityElementsHidden={open()}>
      {state.nested ? (
        <Input label={t("settings.remoteInstances.page.field.sshPasswordOptional")} value={value()} onChange={value.set} />
      ) : null}
      <Button
        testID={`${state.id}-trigger`}
        variant="outline"
        label={template(state.actionKey ?? "settings.common.actions.saveChanges")}
        disabled={!instance()}
        onPress={() => {
          probe("trigger")();
          ask("primary");
        }}
      />
      {answered() ? <View testID={`${state.id}-settled`} class="size-px" /> : null}
    </View>
  );

  return state.nested ? (
    <Dialog open>
      <DialogContent showCloseButton={false}>
        <DialogTitle>{t("settings.remoteInstances.page.title")}</DialogTitle>
        {form()}
        {dialog}
      </DialogContent>
    </Dialog>
  ) : <>{form()}{dialog}</>;
}

function fixture(state: SshConfirmationState) {
  return function SshConfirmationFixture() {
    const mounted = signal(true);
    const ready = signal(state.locale === "en");
    if (state.locale !== "en") void showLocale(state.locale).then(ready.set);
    cleanup(host.on("ssh-confirmation:unmount", () => mounted.set(false)));
    return (
      <View testID="fixture" class="self-start bg-background text-foreground antialiased p-4" style={{
        width: state.width, height: state.height, direction: state.direction,
      }}>
        {mounted() && ready() ? <ConfirmationForm state={state} /> : null}
      </View>
    );
  };
}

export const sshConfirmationFixtures = sshConfirmationStates.map((state) => [state.id, fixture(state)] as const);
