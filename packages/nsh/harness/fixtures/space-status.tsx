import { computed, host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { SpaceStatusLines, SpaceStatusMark } from "../../src/ui/space-status";
import type { SpaceStatusLinesProps } from "../../src/ui/space-status";
import { spaceStatusCatalog, spaceStatusColumns, spaceStatusStates } from "../../src/ui/space-status.states";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { probe } from "../probe";

type FixtureState = typeof spaceStatusStates[number];

function StatusCase({ state }: { state: FixtureState }) {
  const { id, width, direction, props } = state;
  const nextCondition = signal<SpaceStatusLinesProps["spaceCondition"]>(undefined);
  const acted = signal(false);
  const record = (spaceId: string, action: string) => {
    probe(`${spaceId}:${action}`)();
  };
  const failureText = computed(() => ({
    action: nextCondition()?.kind === "action_failed"
      ? t("spaces.failure.projectNotRegistered")
      : props.action?.kind === "failed" && props.action.failure.code === "space_busy" ? t("spaces.failure.busy") : undefined,
    access: props.entry?.accessFailures.map((failure) => failure.code === "login_expired"
      ? t("spaces.failure.loginExpired", { name: "ChatGPT" })
      : t("spaces.failure.unexpected", { message: failure.message || failure.code })),
  }));
  return (
    <View
      testID={`${id}-frame`}
      class="gap-1.5"
      style={{ width, direction }}
      focusable={false}
      onPress={probe(`${id}:parent`)}
    >
      <SpaceStatusLines
        {...props}
        testID={id}
        spaceCondition={nextCondition() ?? props.spaceCondition}
        spaceFailureText={failureText()}
        onAction={() => {
          probe(`${id}:onAction`)();
          acted.set(true);
        }}
        runSpaceAction={(spaceId, action) => {
          record(spaceId, `run:${action}`);
          nextCondition.set(action === "setup"
            ? { kind: "action_failed", action, failure: { code: "project_not_registered", message: "" } }
            : { kind: "busy", action });
        }}
        openDeleteDialog={(spaceId) => record(spaceId, "delete")}
        openAccessDialog={(spaceId, providerId) => record(spaceId, `access:${providerId}`)}
        openSetupOutputDialog={(spaceId) => record(spaceId, "output")}
      />
      <View class="flex-row items-center self-start">
        <SpaceStatusMark {...props} className={undefined} spaceCondition={nextCondition() ?? props.spaceCondition} spaceFailureText={failureText()} testID={`${id}-mark`} />
      </View>
      {acted() ? <View testID={`${id}-handled`} class="absolute top-0 end-0 size-px" /> : null}
    </View>
  );
}

export function SpaceStatusLinesFixture() {
  const selected = spaceStatusStates.find(({ id }) => id === host.params.state);
  const columns = selected ? [[selected]] : spaceStatusColumns;
  const arabic = host.params.locale === "ar";
  useConfigStore.setState({ providers: spaceStatusCatalog });
  useUIStore.setState({ openSettingsAt: (page) => probe(`settings:${page}`)() });
  if (arabic) void showLocale("ar");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start shrink-0 flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {!arabic || locale() === "ar" ? columns.map((column) => (
        <View class="items-start gap-2">
          {column.map((state) => <StatusCase state={state} />)}
        </View>
      )) : null}
    </View>
  );
}
