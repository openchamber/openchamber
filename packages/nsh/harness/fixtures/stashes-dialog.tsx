import { host, signal, View } from "nsh";

import { direction, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { StashesDialog } from "../../src/ui/stashes-dialog";
import { makeStashesFixtureGit, stashesDialogState } from "../../src/ui/stashes-dialog.states";
import { probe } from "../probe";

export function StashesDialogFixture() {
  const state = stashesDialogState(String(host.params.state ?? host.params.from ?? host.params.unit ?? ""));
  const open = signal(state.props.open);
  const localized = signal(state.locale === "en");
  if (!localized()) void showLocale(state.locale).then((loaded) => localized.set(loaded));
  const git = makeStashesFixtureGit(state, (call) => probe(call)());
  const openChange = (next: boolean) => {
    open.set(next);
    probe(next ? "open" : "close")();
  };
  return (
    <View testID="fixture" class="flex-1 self-stretch bg-background text-foreground" style={{ direction: direction() }}>
      {localized() ? (
        <>
          {open() ? null : (
            <Button class="self-start" testID={`${state.id}-open`} label={t("gitView.stashes.title")} onPress={() => openChange(true)} />
          )}
          <StashesDialog
            {...state.props}
            testID={state.id}
            open={open()}
            onOpenChange={openChange}
            onChanged={(change) => probe(change?.affectsIndex ? "changed:index" : "changed:worktree")()}
            git={git}
          />
          <Toaster rtl={state.direction === "rtl"} closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": `${state.id}-notice` }} />
        </>
      ) : null}
    </View>
  );
}
