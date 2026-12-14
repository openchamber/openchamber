import { host, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import french from "../../src/lib/i18n/catalogs/fr.json";
import { Button } from "../../src/ui/button";
import { MobileSidebarFocusChip } from "../../src/ui/mobile-sidebar-focus-chip";
import { attentionFocus, mobileSidebarFocusChipFixtureLocale, mobileSidebarFocusChipStates } from "../../src/ui/mobile-sidebar-focus-chip.states";
import { probe } from "../probe";

function InteractiveChip(props: { coarsePointer?: boolean }) {
  const focus = signal<typeof attentionFocus | null>(null);
  const recordClear = probe("interactive-clear");

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="focus-list" label={t("sessions.sidebar.sections.template.waiting")} onPress={() => focus.set(attentionFocus)} />
      <Button testID="reset-list" label={t("mobile.sessions.showAllAria")} onPress={() => focus.set(null)} />
      <View class="w-80">
        <MobileSidebarFocusChip
          testID="mobile-sidebar-focus-chip-live"
          coarsePointer={props.coarsePointer}
          focus={focus()}
          clearSidebarFocus={() => {
            recordClear();
            focus.set(null);
          }}
        />
      </View>
    </View>
  );
}

export function MobileSidebarFocusChipFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.interactive || host.params.case === "mobile-sidebar-focus-chip-live-empty" || host.params.case === "mobile-sidebar-focus-chip-touch") {
    setLocale("en");
    return <InteractiveChip coarsePointer={host.params.case === "mobile-sidebar-focus-chip-touch" ? true : undefined} />;
  }

  addTranslations({ [mobileSidebarFocusChipFixtureLocale]: french });
  setLocale(mobileSidebarFocusChipFixtureLocale);
  const focus = signal<typeof attentionFocus | null>(attentionFocus);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileSidebarFocusChipStates.map(({ id, width, direction, props }) => {
        const recordClear = probe(`clear:${id}`);
        return (
          <View testID={`${id}-frame`} style={{ width, direction }} onFocusIn={probe(`focus:${id}`)}>
            <MobileSidebarFocusChip
              testID={id}
              focus={props.focus && focus()}
              clearSidebarFocus={() => {
                recordClear();
                focus.set(null);
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
