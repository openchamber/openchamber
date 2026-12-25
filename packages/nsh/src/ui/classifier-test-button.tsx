import { computed, resource, signal, Text, View } from "nsh";

import { testClassifier as requestClassifierTest } from "@/lib/routing/routingApi";
import type { ClassifierTestResult, CustomEndpointInput } from "@/lib/routing/routingApi";

import { direction, t, type LayoutDirection } from "../lib/i18n";
import { Button } from "./button";
import { SETTINGS_HELPER_CLASS } from "./settings-section";

type TestSource = NonNullable<ClassifierTestResult["source"]>;
type TestRequest = (signal: AbortSignal) => Promise<ClassifierTestResult>;

export type ClassifierTestState =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "done"; result: ClassifierTestResult }
  | { kind: "failed"; error: string };

export type ClassifierTestButtonProps = {
  disabled?: boolean;
  draft?: () => CustomEndpointInput | null;
  savedCustom?: boolean;
  directory?: string;
  testClassifier?: (
    custom: CustomEndpointInput | undefined,
    directory: string | undefined,
    savedCustom: boolean | undefined,
    signal: AbortSignal,
  ) => Promise<ClassifierTestResult>;
  classifierSourceNames?: Partial<Record<TestSource, string | null>>;
  initialTestState?: ClassifierTestState;
  direction?: LayoutDirection;
  testID?: string;
  buttonTestID?: string;
};

function describe(state: ClassifierTestState, names: ClassifierTestButtonProps["classifierSourceNames"]): string {
  if (state.kind === "failed") return t("settings.classification.test.failed", { error: state.error });
  if (state.kind !== "done") return "";
  const { result } = state;
  const provider = result.source ? names?.[result.source] ?? "" : "";
  if (result.ok) {
    return t("settings.classification.test.ok", { provider, model: result.model, ms: result.ms });
  }
  if (result.reason === "unavailable") return t("settings.classification.test.unavailable");
  if (result.reason === "timeout") return t("settings.classification.test.timeout", { provider });
  if (result.reason === "unparsable") return t("settings.classification.test.unparsable", { provider });
  if (result.reason === "network") {
    return t("settings.classification.test.network", { provider, error: result.message ?? "" });
  }
  const status = result.status ?? 0;
  if (status === 401 || status === 403) return t("settings.classification.test.keyRejected", { provider, status });
  if (status === 404) return t("settings.classification.test.notFound");
  return t("settings.classification.test.http", { provider, status });
}

export function ClassifierTestButton(props: ClassifierTestButtonProps) {
  const request = signal<TestRequest | undefined>();
  const result = resource<TestRequest, ClassifierTestState>(request, async (test, { signal }) => {
    try {
      return { kind: "done", result: await test(signal) };
    } catch (error) {
      return { kind: "failed", error: error instanceof Error ? error.message : String(error) };
    }
  }, { initialValue: props.initialTestState ?? { kind: "idle" } });

  const state = computed((): ClassifierTestState => result.loading() ? { kind: "running" } : result());
  const busy = () => state().kind === "running";
  const disabled = () => props.disabled === true || busy();
  const report = computed(() => describe(state(), props.classifierSourceNames));
  const failed = () => {
    const current = state();
    return current.kind === "failed" || (current.kind === "done" && !current.result.ok);
  };
  const run = () => {
    if (disabled()) return;
    const custom = props.draft?.();
    if (custom === null) return;
    const { directory, savedCustom } = props;
    const testClassifier = props.testClassifier ?? requestClassifierTest;
    request.set((signal) => testClassifier(custom, directory, savedCustom, signal));
  };

  return (
    <View testID={props.testID} style={{ direction: props.direction }} class="min-w-0 flex-col gap-1.5">
      <Button
        testID={props.buttonTestID ?? (props.testID ? `${props.testID}-button` : undefined)}
        size="sm"
        variant="outline"
        class="self-start focus-visible:bg-btn-outline-bg-hover"
        onPress={run}
        disabled={disabled()}
        label={busy() ? t("settings.classification.test.running") : t("settings.classification.test.button")}
      />
      <View
        testID={props.testID && report() ? `${props.testID}-report` : undefined}
        class={SETTINGS_HELPER_CLASS}
        accessible={Boolean(report())}
        accessibilityLiveRegion="polite"
        accessibilityLabel={report() || undefined}
      >
        {report() ? (
          <Text
            class={`text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${failed() ? "text-status-error" : ""}`}
            style={{ writingDirection: props.direction ?? direction() }}
          >
            {report()}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
