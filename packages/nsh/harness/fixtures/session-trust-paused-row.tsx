import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SessionTrustPausedRow } from "../../src/ui/session-trust-paused-row";
import { sessionTrustPausedRowLocale, sessionTrustPausedRowStates } from "../../src/ui/session-trust-paused-row.states";
import { probe } from "../probe";

function TrustPausedFrame(props: (typeof sessionTrustPausedRowStates)[number]) {
  const requested = signal(false);
  const resumeFolder = (directory: string) => {
    probe(`resume:${props.id}:${directory}`)();
    requested.set(directory === props.props.directory);
    return Promise.resolve();
  };
  return (
    <View testID={`${props.id}-frame`} class="relative" style={{ width: props.width, direction: props.direction }}>
      <SessionTrustPausedRow
        {...props.props}
        testID={props.id}
        resumeFolder={host.params.withoutResume === "true" ? undefined : resumeFolder}
      />
      {requested() ? <View testID={`${props.id}-requested`} class="absolute start-0 top-0 size-px pointer-events-none" /> : null}
    </View>
  );
}

export function SessionTrustPausedRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const targetLocale = host.params.locale === "en" ? "en" : sessionTrustPausedRowLocale;
  void showLocale(targetLocale);
  return (
    <View testID="fixture" style={{ direction: "ltr" }} class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {locale() === targetLocale ? sessionTrustPausedRowStates.map((state) => <TrustPausedFrame {...state} />) : null}
    </View>
  );
}
