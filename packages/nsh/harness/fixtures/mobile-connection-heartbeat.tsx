import { host, platform, signal, Text, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ClockPaused } from "../../src/ui/clock";
import { MobileConnectionHeartbeat } from "../../src/ui/mobile-connection-heartbeat";
import { heartbeatLifecycleId, heartbeatStatesFor } from "../../src/ui/mobile-connection-heartbeat.states";
import { probe } from "../probe";

function LifecycleFixture() {
  const mounted = signal(true);
  const foreground = signal<boolean | undefined>(undefined);
  let answer: ((latency: number | null) => void) | undefined;
  const pingServer = (signal: AbortSignal) => new Promise<number | null>((resolve) => {
    probe("heartbeat-ping")();
    signal.addEventListener("abort", probe("heartbeat-abort"), { once: true });
    answer = resolve;
  });
  return (
    <View testID="fixture" class="w-[360px] p-4">
      {mounted() ? (
        <MobileConnectionHeartbeat
          testID="heartbeat-live"
          status={<Text>{t("mobile.instances.status.connectedDirect")}</Text>}
          pingServer={pingServer}
          active={foreground()}
        />
      ) : null}
      <Button testID="heartbeat-answer" label="Answer ping" onPress={() => answer?.(42)} />
      <Button testID="heartbeat-answer-slow" label="Answer slowly" onPress={() => answer?.(128)} />
      <Button testID="heartbeat-fail" label="Fail ping" onPress={() => answer?.(null)} />
      <Button testID="heartbeat-toggle-foreground" label="Toggle foreground" onPress={() => foreground.set(!(foreground() ?? true))} />
      <Button testID="heartbeat-late-answer" label="Answer later" onPress={() => {
        const pending = answer;
        setTimeout(() => pending?.(42), 500);
      }} />
      <Button testID="heartbeat-unmount" label="Unmount" onPress={() => mounted.set(false)} />
    </View>
  );
}

export function MobileConnectionHeartbeatFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const unit = String(host.params.unit ?? "");
  if (host.params.lifecycle === "true" || unit === heartbeatLifecycleId) return <LifecycleFixture />;
  const states = heartbeatStatesFor(unit);
  const locale = states[0]?.locale;
  const ready = signal(!locale);
  if (locale) void showLocale(locale).then(() => ready.set(true));

  return () => ready() ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <ClockPaused.Provider value={true}>
        {states.map(({ id, width, direction, status, statusKey, latency, inactive }) => (
          <View style={{ width, direction }}>
            <MobileConnectionHeartbeat
              testID={id}
              active={inactive ? false : undefined}
              pingServer={latency === undefined ? () => new Promise<number>(() => undefined) : async () => latency}
              status={status || statusKey ? (
                <View class="min-w-0 flex-row items-center gap-2">
                  <View testID={`${id}-status-dot`} class="size-1.5 shrink-0 rounded-full bg-status-success" accessibilityElementsHidden />
                  <Text testID={`${id}-status`} class="shrink truncate text-[12.5px] leading-[18px] text-foreground">
                    {status ?? (statusKey ? t(statusKey) : "")}
                  </Text>
                </View>
              ) : null}
            />
          </View>
        ))}
      </ClockPaused.Provider>
    </View>
  ) : null;
}
