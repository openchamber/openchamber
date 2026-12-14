import { host, platform, signal, Text, View } from "nsh";
import { DEFAULT_PIN_LIST, SIDEBAR_SECTIONS_MAX } from "@/lib/sidebarSections";

import { showLocale, t } from "../../src/lib/i18n";
import { MobilePinToSheet } from "../../src/ui/mobile-pin-to-sheet";
import type { MobilePinToSheetProps } from "../../src/ui/mobile-pin-to-sheet";
import { mobilePinToSheetState } from "../../src/ui/mobile-pin-to-sheet.states";
import { probe } from "../probe";

type Pin = (listId: string) => void;

function FixtureButton(props: { id: string; label: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.label} onPress={props.onPress}
      class="h-8 self-start justify-center px-2 text-[13.5px] leading-5">
      <Text>{props.label}</Text>
    </View>
  );
}

export function MobilePinToSheetFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = mobilePinToSheetState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  if (!ready()) void showLocale(state.locale).then((loaded) => ready.set(loaded));

  const newList = signal<{ pin: Pin } | null>(null);
  const current = signal(state.current);
  const afterClose = (action: string) => {
    if (request()) probe("action-before-close")();
    probe(action)();
  };
  const newRequest = (): NonNullable<MobilePinToSheetProps["pinToRequest"]> => ({
    current: current(),
    pin: (listId) => { afterClose(`pin:${listId ?? "default"}`); current.set(listId ?? DEFAULT_PIN_LIST); },
    unpin: () => { afterClose("unpin"); current.set(null); },
  });
  const request = signal<MobilePinToSheetProps["pinToRequest"]>(state.open ? newRequest() : null);

  return (
    <View testID="fixture" class="w-full flex-1 bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <View testID={state.id} class="min-h-0 flex-1" style={{ width: state.width, maxWidth: "100%" }}>
        {ready() ? (
          <>
            {!request() ? (
              newList() ? (
                <FixtureButton id={`${state.id}-create`} label={t("sessions.sidebar.pinTo.newListCreate")} onPress={() => {
                  const pending = newList();
                  newList.set(null);
                  pending?.pin("created");
                }} />
              ) : (
                <FixtureButton id={`${state.id}-open`} label={t("sessions.sidebar.pinTo.label")} onPress={() => {
                  probe("open")();
                  request.set(newRequest());
                }} />
              )
            ) : null}
            <MobilePinToSheet
              testID={state.id}
              pinToRequest={request()}
              pinLists={state.pinLists}
              canAddSidebarSection={state.customSectionCount < SIDEBAR_SECTIONS_MAX}
              closePinToRequest={() => {
                probe("close")();
                request.set(null);
              }}
              requestNewPinList={(pin) => {
                afterClose("request-new-list");
                newList.set({ pin });
              }}
            />
          </>
        ) : null}
      </View>
    </View>
  );
}
