import { host, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { InstallConflictsDialog } from "../../src/ui/install-conflicts-dialog";
import { conflictsDialogState, replacementConflicts } from "../../src/ui/install-conflicts-dialog.states";
import { probe } from "../probe";

export function InstallConflictsDialogFixture() {
  const state = conflictsDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then(ready.set);
  const open = signal(state.props.open);
  const conflicts = signal(state.props.conflicts);
  const changed = (next: boolean) => {
    probe(`${state.id}:open:${next}`)();
    open.set(next);
  };

  return (
    <View testID="fixture" class="flex-1 w-full bg-background text-foreground" style={{ direction: state.direction }}>
      {ready() ? (
        <>
          {open() ? null : (
            <View class="items-start p-4">
              <Button testID={`${state.id}-open`} label={t("settings.skills.catalog.conflicts.title")} onPress={() => changed(true)} />
            </View>
          )}
          <InstallConflictsDialog
            testID={state.id}
            open={open()}
            conflicts={conflicts()}
            onOpenChange={changed}
            onConfirm={(decisions) => {
              probe(`${state.id}:onConfirm`)();
              probe(`${state.id}:decisions:${JSON.stringify(decisions)}`)();
              if (host.params.refreshOnConfirm === "true") conflicts.set(replacementConflicts);
            }}
          />
        </>
      ) : null}
    </View>
  );
}
