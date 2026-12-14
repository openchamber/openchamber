import { host, platform, signal, View } from "nsh";

import type { MobileHeaderDraft } from "@/apps/mobileRequestHeaders";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileConnectionHeaders } from "../../src/ui/mobile-connection-headers";
import { mobileConnectionHeadersSelectedStates } from "../../src/ui/mobile-connection-headers.states";
import type { MobileConnectionHeadersState } from "../../src/ui/mobile-connection-headers.states";
import { probe } from "../probe";

const describe = (value: MobileHeaderDraft[]) => JSON.stringify(value.map((header) => [header.name, header.value]));

function HeadersFrame(props: { state: MobileConnectionHeadersState }) {
  const { id, width, direction } = props.state;
  const value = signal<MobileHeaderDraft[]>(props.state.props.value);
  const onChange = (next: MobileHeaderDraft[]) => {
    probe(`${id}:onChange:${describe(next)}`)();
    value.set(next);
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <MobileConnectionHeaders testID={id} value={value()} onChange={onChange} disabled={props.state.props.disabled} />
    </View>
  );
}

export function MobileConnectionHeadersFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const states = mobileConnectionHeadersSelectedStates(host.params.state === undefined ? undefined : String(host.params.state));
  const wanted = states[0]?.locale ?? "en";
  if (locale() !== wanted) void showLocale(wanted);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {locale() === wanted ? states.map((state) => <HeadersFrame state={state} />) : null}
    </View>
  );
}
