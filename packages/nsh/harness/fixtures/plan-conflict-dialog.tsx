import { cleanup, host, platform, signal, Storage, View, windowSize } from "nsh";

import { applyLocale, direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PlanConflictDialog } from "../../src/ui/plan-conflict-dialog";
import { planConflictBackend, planConflictDialogState, planConflictTarget } from "../../src/ui/plan-conflict-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function PlanConflictDialogFixture() {
  const state = planConflictDialogState(String(host.params.state ?? host.params.unit));
  const target = planConflictTarget(state);
  const open = signal(!state.closed);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const previous = locale();
  if (previous !== state.locale) void showLocale(state.locale);
  cleanup(() => applyLocale(previous));
  const closed = probe(`${state.id}:close`);
  const resolve = probe(`${state.id}:resolve`);
  let finish: (() => void) | undefined;
  const backend = planConflictBackend(state, async (...args) => {
    resolve();
    void Storage.setItem(`${state.id}:payload`, JSON.stringify(args));
    if (state.resolve === "pending") return new Promise<{ ok: boolean }>(() => {});
    if (state.resolve === "late") return new Promise<{ ok: boolean }>((complete) => {
      finish = () => { finish = undefined; complete({ ok: true }); probe(`${state.id}:settled`)(); };
    });
    if (state.resolve === "changed") throw Object.assign(new Error("Changed"), { name: "StorageRequestError", code: "conflict_changed" });
    if (state.resolve === "failed") throw new Error("Failed");
    return { ok: true };
  });

  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...windowSize(), direction: direction() }}>
      {locale() === state.locale ? (
        <>
          {open() ? null : (
            <View class="items-start p-4">
              <Button testID={`${state.id}-open`} label={t("settings.account.storage.conflict.open")} onPress={() => { open.set(true); finish?.(); }} />
            </View>
          )}
          <PlanConflictDialog
            testID={state.id}
            target={open() ? target : null}
            backend={backend}
            containerWidth={state.width < 1280 || state.locale === "ar" ? state.width : undefined}
            onClose={() => { closed(); open.set(false); }}
          />
          <Toaster rtl={direction() === "rtl"} closeLabel={t("dialog.common.actions.close")}
            testIDs={{ "toast-1": `${state.id}-notice` }} />
        </>
      ) : null}
    </View>
  );
}
