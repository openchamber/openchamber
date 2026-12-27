import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SkillUseField } from "../../src/ui/skill-use-field";
import {
  skillUseFieldColumns, skillUseFieldErrorID, skillUseFieldOff, skillUseFieldOn,
} from "../../src/ui/skill-use-field.states";
import type { SkillUseFieldState } from "../../src/ui/skill-use-field.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function SkillUseFrame({ state }: { state: SkillUseFieldState }) {
  const { id, width, direction, props, write } = state;
  const manual = signal(props.manual);
  const switchState = signal(state.switchState);
  const skill = signal(props.skill);
  return (
    <View testID={id} class="@container" style={{ width, direction }}>
      <SkillUseField
        {...props}
        skill={skill()}
        testID={id}
        manual={manual()}
        skillSwitchState={switchState()}
        onManualChange={(next) => {
          probe(`${id}:manual:${next}`)();
          manual.set(next);
        }}
        setSkillEnabled={async (target, enabled, directory) => {
          probe(`${id}:switch:${target.id}:${enabled}:${directory}`)();
          if (write === "pending") return new Promise<boolean>(() => {});
          if (write === "fail") return false;
          const restored = state.switchState?.enabled ? state.switchState : skillUseFieldOn;
          switchState.set(enabled ? restored : skillUseFieldOff);
          if (host.params.moves === "true") skill.set({ ...target, id: "other", name: "Other" });
          return true;
        }}
      />
    </View>
  );
}

export function SkillUseFieldFixture() {
  const language = host.params.locale === "en" ? "en" : "ar";
  const columns = skillUseFieldColumns(String(host.params.state ?? ""));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (locale() !== language) void showLocale(language);
  return (
    <>
      {locale() === language ? (
        <View
          testID="fixture"
          class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground"
          style={{ direction: "ltr", paddingTop: columns.length === 1 ? 88 : 16 }}
        >
          {columns.map((column) => (
            <View class="items-start gap-3">
              {column.map((state) => <SkillUseFrame state={state} />)}
            </View>
          ))}
        </View>
      ) : null}
      <Toaster rtl={language === "ar"} closeLabel={t("gitView.common.close")} testIDs={{ "toast-1": skillUseFieldErrorID }} />
    </>
  );
}
