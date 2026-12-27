import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { reportSettingsSaveState } from "@/lib/persistence";
import type { ClassifierSource, RoutingState } from "@/lib/routing/routingApi";

import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Button } from "./button";
import { ClassifierTestButton } from "./classifier-test-button";
import type { ClassifierTestButtonProps } from "./classifier-test-button";
import { CustomEndpointFields } from "./custom-endpoint-fields";
import type { CustomEndpointFieldsProps } from "./custom-endpoint-fields";
import { Input } from "./input/input";
import { SettingsInlineLink } from "./jev-access-note";
import { SettingsPageLayout } from "./settings-page-layout";
import {
  SETTINGS_DESCRIPTION_CLASS,
  SETTINGS_FIELDS_STACK_CLASS,
  SETTINGS_HELPER_CLASS,
  SettingsFieldRow,
  SettingsRadioGroup,
  SettingsRadioOption,
  SettingsSection,
} from "./settings-section";

const CLASSIFICATION_DOCS_URL = "https://docs.openchamber.dev/classification-providers/";

export type ClassificationRouting = Pick<
  RoutingState,
  "available" | "classifier" | "tokenPresent" | "geminiKeyPresent" | "customEndpoint" | "enterpriseMode"
> & {
  loaded: boolean;
  loadError: string | null;
  load: () => Promise<void>;
  setClassifierSource: (source: ClassifierSource) => Promise<void>;
  setToken: (token: string) => Promise<void>;
  clearToken: () => Promise<void>;
  setGeminiKey: (key: string) => Promise<void>;
  clearGeminiKey: () => Promise<void>;
  setCustomEndpoint?: CustomEndpointFieldsProps["setCustomEndpoint"];
  clearCustomEndpoint?: CustomEndpointFieldsProps["clearCustomEndpoint"];
};

export type ClassificationProvidersPageProps = {
  titleLeading: JSX.Element;
  onOpenProvider: (providerId: string) => void;
  routing?: ClassificationRouting;
  hubLocked?: boolean;
  remoteTarget?: boolean;
  sourceNames?: ClassifierTestButtonProps["classifierSourceNames"];
  directory?: string;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const errorText = (error: Error | string) => (error instanceof Error ? error.message : error);

function MissingKeyDescription(props: { text: string; linkLabel: string; onOpen: () => void }) {
  return (
    <Text>
      {props.text}
      {" "}
      <SettingsInlineLink onClick={props.onOpen}>{props.linkLabel}</SettingsInlineLink>
    </Text>
  );
}

function KeyField(props: {
  label: string;
  info: string;
  present: boolean;
  save: (value: string) => Promise<void>;
  clear: () => Promise<void>;
  testID?: string;
}) {
  const input = signal("");
  const busy = signal(false);
  const error = signal<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    busy.set(true);
    error.set(null);
    try {
      await action();
    } catch (failure) {
      error.set(errorText(failure instanceof Error ? failure : String(failure)));
    } finally {
      busy.set(false);
    }
  };

  const save = () => {
    const value = input().trim();
    if (!value) return;
    void run(async () => {
      await props.save(value);
      input.set("");
    });
  };

  return (
    <>
      <SettingsFieldRow label={props.label} info={props.info}>
        <View class="w-full min-w-0 flex-row items-center gap-2">
          <Input
            testID={part(props.testID, "input")}
            masked
            value={input()}
            onChange={(value) => input.set(value)}
            onSubmit={save}
            placeholder={props.present ? t("settings.routing.token.replacePlaceholder") : t("settings.routing.token.placeholder")}
            label={props.label}
            class="h-8 min-w-0 flex-1 rounded-md px-3 @xl:w-[226px] @xl:flex-none max-[1025px]:pointer-coarse:min-h-9 @xl:max-[1025px]:pointer-coarse:w-[255px]"
            disabled={busy()}
          />
          <Button
            testID={part(props.testID, "save")}
            size="sm"
            variant="outline"
            onPress={save}
            disabled={busy() || input().trim().length === 0}
            label={t("settings.routing.token.save")}
          />
          <If when={props.present}>
            <Button
              testID={part(props.testID, "remove")}
              size="sm"
              variant="ghost"
              onPress={() => void run(props.clear)}
              disabled={busy()}
              label={t("settings.routing.token.remove")}
            />
          </If>
        </View>
      </SettingsFieldRow>
      <If when={error()}><Text testID={part(props.testID, "error")} class={SETTINGS_DESCRIPTION_CLASS}>{error()}</Text></If>
    </>
  );
}

export function ClassificationProvidersPage(props: ClassificationProvidersPageProps) {
  const routing = () => props.routing ?? null;
  const hubLocked = () => props.hubLocked ?? false;
  const remoteLocked = () => (props.remoteTarget ?? false) && hubLocked();
  const locked = () => hubLocked() || (routing()?.enterpriseMode ?? false);
  const openExternal = (url: string) => (props.openExternalUrl ? props.openExternalUrl(url) : void openUrl(url));

  const load = computed(() => props.routing?.load ?? null);
  effect(() => {
    const run = load();
    if (run) untracked(() => void run());
  });

  const pick = async (source: ClassifierSource) => {
    const current = routing();
    if (!current) return;
    reportSettingsSaveState("saving");
    try {
      await current.setClassifierSource(source);
      reportSettingsSaveState("saved");
    } catch {
      reportSettingsSaveState("error");
    }
  };

  const status = () => {
    const current = routing();
    const classifier = current?.classifier ?? null;
    if (locked()) {
      return current?.customEndpoint?.pinned ? t("settings.classification.status.enterprisePinned") : t("settings.classification.status.enterprise");
    }
    if (!classifier || classifier.selected === "off") return null;
    if (classifier.effective === null) return t("settings.classification.status.none");
    const effectiveName = classifier.effective === "off" ? null : props.sourceNames?.[classifier.effective] ?? null;
    return classifier.effective !== classifier.selected && effectiveName
      ? t("settings.classification.status.fallback", { provider: effectiveName })
      : null;
  };

  const usable = (source: ClassifierSource) => routing()?.classifier?.sources.find((entry) => entry.id === source)?.usable === true;

  const classifier = () => routing()?.classifier ?? null;
  const ready = () => Boolean(routing()?.loaded && routing()?.available && classifier());
  const editable = () => !locked();
  const custom = () => routing()?.customEndpoint ?? null;

  const body = () => {
    const selected = () => classifier()?.selected;
    const option = (source: ClassifierSource, label: string, description: JSX.Element, disabled: boolean) => (
      <SettingsRadioOption
        testID={part(props.testID, `source-${source}`)}
        selected={selected() === source}
        disabled={disabled}
        onSelect={() => void pick(source)}
        label={label}
        description={description}
      />
    );
    const missing = (key: I18nKey, provider: string, providerId: string) => (
      <MissingKeyDescription
        text={translate(key)}
        linkLabel={t("settings.classification.source.openProvider", { provider })}
        onOpen={() => props.onOpenProvider(providerId)}
      />
    );
    return (
      <>
        <SettingsSection
          testID={part(props.testID, "model")}
          title={t("settings.classification.model.title")}
          info={t("settings.classification.model.info")}
          settingsItem="providers.classification"
        >
          <View class={SETTINGS_FIELDS_STACK_CLASS}>
            {status() ? <Text testID={part(props.testID, "status")} class={SETTINGS_HELPER_CLASS}>{status()}</Text> : null}
            <SettingsRadioGroup accessibilityLabel={t("settings.classification.model.title")}>
              {option("off", t("settings.classification.source.off.name"), t("settings.classification.source.off.description"), remoteLocked())}
              {locked() ? null : (
                <>
                  {usable("zen-promo") || selected() === "zen-promo"
                    ? option(
                      "zen-promo",
                      t("settings.classification.source.zenPromo.name"),
                      usable("zen-promo") ? t("settings.classification.source.zenPromo.description") : t("settings.classification.source.zenPromo.unavailable"),
                      !usable("zen-promo"),
                    )
                    : null}
                  {option(
                    "zen-key",
                    t("settings.classification.source.zenKey.name"),
                    usable("zen-key") ? t("settings.classification.source.zenKey.description") : missing("settings.classification.source.zenKey.missing", "OpenCode Zen", "opencode"),
                    !usable("zen-key"),
                  )}
                  {option(
                    "openrouter",
                    t("settings.classification.source.openrouter.name"),
                    usable("openrouter") ? t("settings.classification.source.openrouter.description") : missing("settings.classification.source.openrouter.missing", "OpenRouter", "openrouter"),
                    !usable("openrouter"),
                  )}
                  {option(
                    "vercel",
                    t("settings.classification.source.vercel.name"),
                    usable("vercel") ? t("settings.classification.source.vercel.description") : missing("settings.classification.source.vercel.missing", "Vercel AI Gateway", "vercel"),
                    !usable("vercel"),
                  )}
                  {option(
                    "gemini",
                    t("settings.classification.source.gemini.name"),
                    usable("gemini")
                      ? t("settings.classification.source.gemini.description")
                      : `${t("settings.classification.source.gemini.description")} ${t("settings.classification.source.gemini.missing")}`,
                    !usable("gemini"),
                  )}
                  {option(
                    "typesafe",
                    t("settings.classification.source.typesafe.name"),
                    routing()?.tokenPresent ? t("settings.classification.source.typesafe.description") : t("settings.classification.source.typesafe.missing"),
                    !routing()?.tokenPresent,
                  )}
                </>
              )}
              {!locked() || custom()?.pinned
                ? option(
                  "custom",
                  t("settings.classification.source.custom.name"),
                  custom() && usable("custom")
                    ? t("settings.classification.source.custom.description", { url: custom()?.url ?? "" })
                    : t("settings.classification.source.custom.missing"),
                  !usable("custom") || remoteLocked(),
                )
                : null}
            </SettingsRadioGroup>

            <If when={editable()}>
              <KeyField
                testID={part(props.testID, "token")}
                label={t("settings.routing.token.label")}
                info={t("settings.routing.token.info")}
                present={routing()?.tokenPresent ?? false}
                save={async (token) => routing()?.setToken(token)}
                clear={async () => routing()?.clearToken()}
              />
              <KeyField
                testID={part(props.testID, "gemini")}
                label={t("settings.classification.gemini.key.label")}
                info={t("settings.classification.gemini.key.info")}
                present={routing()?.geminiKeyPresent ?? false}
                save={async (key) => routing()?.setGeminiKey(key)}
                clear={async () => routing()?.clearGeminiKey()}
              />
            </If>
            <SettingsFieldRow label={null}>
              <ClassifierTestButton
                testID={part(props.testID, "test")}
                disabled={remoteLocked() || (classifier()?.effective ?? null) === null}
                directory={props.directory}
                classifierSourceNames={props.sourceNames}
              />
            </SettingsFieldRow>
          </View>
        </SettingsSection>
        <If when={editable() || custom()?.pinned}>
          <CustomEndpointFields
            testID={part(props.testID, "custom")}
            customEndpoint={custom()}
            setCustomEndpoint={async (endpoint) => routing()?.setCustomEndpoint?.(endpoint)}
            clearCustomEndpoint={async () => routing()?.clearCustomEndpoint?.()}
            directory={props.directory}
            classifierSourceNames={props.sourceNames}
          />
        </If>
      </>
    );
  };

  return (
    <SettingsPageLayout
      testID={props.testID}
      title={t("settings.classification.page.title")}
      titleLeading={props.titleLeading}
      description={(
        <Text class={SETTINGS_DESCRIPTION_CLASS}>
          {t("settings.classification.page.description")}
          {" "}
          <SettingsInlineLink onClick={() => openExternal(CLASSIFICATION_DOCS_URL)}>{t("settings.classification.page.docsLink")}</SettingsInlineLink>
        </Text>
      )}
      showSaveStatus
    >
      {() => {
        const loadError = routing()?.loadError;
        return loadError ? <Text testID={part(props.testID, "load-error")} class={SETTINGS_DESCRIPTION_CLASS}>{t("settings.routing.loadError", { error: loadError })}</Text> : null;
      }}
      <If when={routing()?.loaded && !ready()}>
        <Text testID={part(props.testID, "unavailable")} class={SETTINGS_DESCRIPTION_CLASS}>{t("settings.classification.unavailable")}</Text>
      </If>
      <If when={ready()}>{body()}</If>
    </SettingsPageLayout>
  );
}
