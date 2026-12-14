import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { InstallSkillDialog } from "../../src/ui/install-skill-dialog";
import { INSTALL_SKILL_FRAME, INSTALL_SKILL_UNIT, installSkillState, installSkillUnits } from "../../src/ui/install-skill-dialog.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function InstallSkillDialogFixture() {
  const state = installSkillState(String(host.params.unit ?? INSTALL_SKILL_UNIT));
  const open = signal(state.open);
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...INSTALL_SKILL_FRAME, width: state.width, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {!state.open || state.items.length === 0 ? <View testID={`${INSTALL_SKILL_UNIT}-frame`} class="flex-1" /> : null}
      {ready() ? (
        <InstallSkillDialog
          testID={INSTALL_SKILL_UNIT}
          open={open()}
          onOpenChange={(next) => {
            probe(`open:${next}`)();
            open.set(next);
          }}
          items={state.items}
          projects={state.projects}
          activeProjectId={state.activeProjectId}
          settingsDirectory={state.settings && { checkout: state.settings.checkout }}
          isInstalling={state.isInstalling}
          installSkills={(request, options) => {
            probe(`install:${JSON.stringify([request, options])}`)();
            return Promise.resolve(request.conflictDecisions ? { ok: true } : state.response ?? { ok: true });
          }}
          loadSource={(sourceId, options) => {
            probe(`load:${JSON.stringify([sourceId, options])}`)();
            return Promise.resolve(true);
          }}
        />
      ) : null}
      <Toaster rtl={state.locale === "ar"} />
    </View>
  );
}

export const installSkillFixtures = installSkillUnits.map((id) => [id, InstallSkillDialogFixture] as const);
