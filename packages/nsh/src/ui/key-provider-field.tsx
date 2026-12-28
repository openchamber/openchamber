import { signal, Text, View } from "nsh";

import type { useKeyProviders } from "@/hooks/useKeyProviders";
import type { approveKeyProvider as approveKeyProviderFn, KeyProvider } from "@/lib/voice/keyProviders";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { SettingsInlineLink } from "./jev-access-note";
import { Select } from "./select";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsStackedField } from "./settings-section";

const NONE_ITEM = "none";
const PROVIDER_ITEM_PREFIX = "provider:";

export type KeyProvidersState = ReturnType<typeof useKeyProviders>;
type KeyApproval = Awaited<ReturnType<typeof approveKeyProviderFn>>;

export type KeyProviderSupport = {
  keyProviders?: KeyProvidersState;
  autoSelectedKeyProvider?: (providers: readonly KeyProvider[]) => KeyProvider | null;
  originOf?: (address: string) => string | null;
  approveKeyProvider?: (address: string, provider: KeyProvider) => Promise<KeyApproval>;
  markKeyProvidersStale?: (grantedOrigin: string | null) => void;
  testID?: string;
};

type KeyProviderFieldProps = KeyProviderSupport & {
  committedUrl: string;
  chosen: string | undefined;
  onChoose: (providerId: string) => void;
  typedKeySaved: boolean;
};

const NO_PROVIDERS: KeyProvidersState = { providers: [], failed: false, settled: false, refresh: () => undefined, runtimeKey: "" };

function KeyProviderField(props: KeyProviderFieldProps) {
  const outcomes = signal<Record<string, "refused" | "failed">>({});
  const record = (key: string, outcome?: "refused" | "failed") => {
    const next = { ...outcomes() };
    if (outcome) next[key] = outcome;
    else delete next[key];
    outcomes.set(next);
  };
  const id = props.testID;

  return () => {
    const { providers, failed, settled, refresh, runtimeKey } = props.keyProviders ?? NO_PROVIDERS;
    const { chosen, typedKeySaved } = props;
    if (providers.length === 0 && !chosen && !failed) return null;
    const address = props.committedUrl.trim();
    const selectedId = typedKeySaved ? "" : (chosen ?? props.autoSelectedKeyProvider?.(providers)?.id ?? "");
    const selected = providers.find((provider) => provider.id === selectedId);
    const autoSelected = !typedKeySaved && chosen === undefined && selected !== undefined;
    const origin = props.originOf?.(address) ?? null;
    const needsApproval = !typedKeySaved && settled && selected !== undefined && origin !== null && !selected.approved;
    const unavailable = !typedKeySaved && !failed && settled && selectedId !== "" && selected === undefined;
    const attempt = selected === undefined ? null : [runtimeKey, selected.id, origin].join("\n");
    const outcome = attempt === null ? undefined : outcomes()[attempt];

    const approve = () => {
      if (selected === undefined || attempt === null) return;
      record(attempt);
      void props.approveKeyProvider?.(address, selected).then((result) => {
        record(attempt, result === "refused" || result === "failed" ? result : undefined);
        props.markKeyProvidersStale?.(result === "added" || result === "kept" ? origin : null);
      });
    };

    const line = typedKeySaved
      ? t("settings.voice.page.providerKey.typedKeyUsed")
      : failed
        ? t("settings.voice.page.providerKey.loadFailed")
        : needsApproval && selected && origin && outcome === "refused"
          ? t("settings.voice.page.providerKey.changed", { provider: selected.name, server: origin })
          : needsApproval && outcome === "failed"
            ? t("settings.voice.page.providerKey.approveFailed")
            : needsApproval && selected && origin
              ? t("settings.voice.page.providerKey.needsApproval", { provider: selected.name, server: origin })
              : unavailable
                ? t("settings.voice.page.providerKey.unavailable", { provider: selectedId })
                : autoSelected
                  ? t("settings.voice.page.providerKey.auto")
                  : "";
    const action = !typedKeySaved && failed
      ? { label: t("settings.voice.page.voiceList.retry"), run: refresh }
      : needsApproval
        ? { label: t("settings.voice.page.providerKey.approve"), run: approve }
        : null;

    const noneLabel = t("settings.voice.page.providerKey.none");
    return (
      <SettingsStackedField
        testID={id}
        label={t("settings.voice.page.field.providerKey")}
        info={t("settings.voice.page.providerKey.info")}
        descriptionPlacement="after"
        description={
          <View testID={id ? `${id}-status` : undefined} accessibilityLiveRegion="polite" class="min-h-[1.125rem] flex-row items-start gap-2">
            <Text class="min-w-0 flex-1">{line}</Text>
            {action ? (
              <View class="shrink-0">
                <SettingsInlineLink onClick={action.run}>{action.label}</SettingsInlineLink>
              </View>
            ) : null}
          </View>
        }
      >
        <Select
          testID={id ? `${id}-select` : undefined}
          label={t("settings.voice.page.field.providerKey")}
          value={selectedId === "" ? NONE_ITEM : `${PROVIDER_ITEM_PREFIX}${selectedId}`}
          disabled={typedKeySaved}
          triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
          options={[
            { value: NONE_ITEM, title: noneLabel },
            ...providers.map((provider) => ({ value: `${PROVIDER_ITEM_PREFIX}${provider.id}`, title: provider.name })),
            ...(unavailable ? [{ value: `${PROVIDER_ITEM_PREFIX}${selectedId}`, title: selectedId }] : []),
          ]}
          renderValue={() => <Text class="truncate">{selectedId === "" ? noneLabel : (selected?.name ?? selectedId)}</Text>}
          onValueChange={(item) => {
            outcomes.set({});
            props.onChoose(item === NONE_ITEM ? "" : item.slice(PROVIDER_ITEM_PREFIX.length));
          }}
        />
      </SettingsStackedField>
    );
  };
}

type AddressProps = KeyProviderSupport & { serverUrl: string; committedUrl: string };

export function CompatibleKeyProviderField(props: AddressProps) {
  const chosen = select(useConfigStore, (state) => state.openaiCompatibleKeyProvider);
  const typedKeySaved = select(useConfigStore, (state) => state.voiceApiKeys.openaiCompatible);
  return () => (
    <KeyProviderField
      {...props}
      chosen={chosen()}
      onChoose={(providerId) => useConfigStore.getState().setOpenaiCompatibleKeyProvider(providerId)}
      typedKeySaved={typedKeySaved()}
    />
  );
}

export function SttKeyProviderField(props: AddressProps) {
  const chosen = select(useConfigStore, (state) => state.sttKeyProvider);
  const typedKeySaved = select(useConfigStore, (state) => state.voiceApiKeys.stt);
  return () => (
    <KeyProviderField
      {...props}
      chosen={chosen()}
      onChoose={(providerId) => useConfigStore.getState().setSttKeyProvider(providerId)}
      typedKeySaved={typedKeySaved()}
    />
  );
}
