import { host, platform, signal, View } from "nsh";

import { direction, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { StashDialog } from "../../src/ui/stash-dialog";
import { stashDialogStates } from "../../src/ui/stash-dialog.states";
import { probe } from "../probe";

export const stashDialogFixtures = stashDialogStates.map((state) => [
  state.id,
  function StashDialogFixture() {
    if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
    const open = signal(state.props.open);
    const ready = signal(state.locale === undefined);
    if (state.locale) void showLocale(state.locale).then((loaded) => ready.set(loaded));
    const opened = probe(`${state.id}:open`);
    const closed = probe(`${state.id}:close`);
    const confirmed = probe(`${state.id}:confirm`);
    const restored = probe(`${state.id}:with-restore`);
    const skipped = probe(`${state.id}:without-restore`);
    let fail = state.result === "fail-once";

    return (
      <View testID="fixture" class="w-full flex-1 items-start bg-background p-4 antialiased" style={{ direction: direction() }}>
        {ready() ? (
          <>
            {!open() ? (
              <Button
                testID={`${state.id}-open`}
                label={t("gitView.stash.title")}
                onPress={() => {
                  opened();
                  open.set(true);
                }}
              />
            ) : null}
            <StashDialog
              {...state.props}
              testID={state.id}
              open={open()}
              onOpenChange={(next) => {
                if (!next) closed();
                open.set(next);
              }}
              onConfirm={(restoreAfter) => {
                confirmed();
                (restoreAfter ? restored : skipped)();
                if (state.result === "pending") return new Promise<void>(() => {});
                if (fail) {
                  fail = false;
                  return Promise.reject(new Error(t("gitView.branch.operationFailed")));
                }
                return Promise.resolve();
              }}
            />
            {state.result === "fail-once" ? <Toaster testIDs={{ "toast-1": `${state.id}-error` }} /> : null}
          </>
        ) : null}
      </View>
    );
  },
] as const);
