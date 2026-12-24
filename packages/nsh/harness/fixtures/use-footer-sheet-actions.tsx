import { computed, host, platform, signal, View } from "nsh";
import { t as nativeT } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { Icon } from "../../src/ui/icon";
import { MobileSheetRow } from "../../src/ui/mobile-sheet-list/mobile-sheet-list";
import { Toaster } from "../../src/ui/sonner";
import { buildFooterSheetActions, useFooterSheetActions } from "../../src/ui/use-footer-sheet-actions";
import { footerSheetColumns, footerSheetFixtureParams } from "../../src/ui/use-footer-sheet-actions.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

type Frame = (typeof footerSheetColumns)[number][number];
const arabic: Parameters<typeof buildFooterSheetActions>[1] = (key) => nativeT(key, { locale: "ar" });

function ActionFrame({ frame }: { frame: Frame }) {
  const { id, width, direction, props } = frame;
  const playing = signal(props.playing ?? false);
  const pinned = signal(props.pinned);
  const callback = (action: string) => {
    probe(`${id}:${action}`)();
    if (action.startsWith("tts:play:")) playing.set(true);
    if (action === "tts:stop") playing.set(false);
    if (action === "pin-context") pinned.set(!pinned());
  };
  const actions = computed(() => {
    const text = direction === "rtl" ? arabic : t;
    const params = footerSheetFixtureParams(props, playing(), pinned(), callback, text, <Icon name="apps-2-add" class="size-4" />);
    const entries = direction === "rtl" ? buildFooterSheetActions(params, arabic) : useFooterSheetActions(params);
    return props.omitPointerRows ? entries.filter((entry) => !entry.onPointerRow) : entries;
  });

  return (
    <View testID={id} style={{ width, direction, minHeight: 1 }}>
      <Each of={actions()} key={(action) => action.id}>
        {(action) => (
          <MobileSheetRow
            testID={`${id}-${action().id}`}
            label={action().label}
            leading={<View class="size-4 shrink-0 items-center justify-center text-muted-foreground">{action().icon}</View>}
            disabled={action().disabled}
            onPress={() => action().onSelect()}
          />
        )}
      </Each>
    </View>
  );
}

export function FooterSheetActionsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void loadEngineLocale("ar");
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {footerSheetColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((frame) => <ActionFrame frame={frame} />)}
        </View>
      ))}
      {host.params.observeCopy === "true" ? <Toaster closeLabel={t("dialog.common.actions.close")} /> : null}
    </View>
  );
}
