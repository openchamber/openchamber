import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Input as NativeInput } from "nsh/base";

import type { WebSearchConnectAnswer, WebSearchConnectMethod, WebSearchProvider, WebSearchProviderAccess, WebSearchSelection } from "@/lib/opencode/websearch";
import type { useWebSearchStore, WebSearchSnapshot } from "@/stores/useWebSearchStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FieldEdges, FIELD_SURFACE } from "./input/input";
import { SettingsBackButton, SettingsCard, SettingsCardIcon, SettingsCardPill, SETTINGS_CARD_GRID_CLASS } from "./settings-cards";
import type { SettingsCardAction } from "./settings-cards";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsProjectSelector } from "./settings-project-selector";
import type { SettingsProjectSelectorProps } from "./settings-project-selector";
import { SettingsChipGroup, SettingsFieldRow, SettingsSection, SETTINGS_CONTROL_CLUSTER_CLASS, SETTINGS_HELPER_CLASS } from "./settings-section";
import { toast } from "./toast";

type Store = ReturnType<typeof useWebSearchStore.getState>;
export type WebSearchHost = Pick<Store, "load" | "setSelection" | "saveKey" | "removeKey">;
export type WebSearchPageProps = {
  scope?: string;
  state?: Store["state"];
  host?: WebSearchHost;
  enterpriseMode?: boolean;
  machineLock?: string | null;
  projectSelector?: SettingsProjectSelectorProps;
  testID?: string;
};

type ProviderEntry = { provider: WebSearchProvider; access: WebSearchProviderAccess | null; usable: boolean; };
type ModeValue = WebSearchSelection["kind"];
type ProviderChoice = { scope: string; id: string };
type ModeOption = { value: ModeValue; label: string; disabled?: boolean };
type Choose = (selection: WebSearchSelection) => void;
type KeyInput = { id: string; field: string | null; name: string; placeholder: string; url: boolean };

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const INPUT_CLASS = "min-w-0 flex-1 rounded-md px-3 font-mono text-xs";

function CredentialInput(props: {
  label: string;
  value: string;
  placeholder: string;
  masked?: boolean;
  url?: boolean;
  testID?: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return <View class={`${FIELD_SURFACE} ${INPUT_CLASS} h-8`}>
    <FieldEdges radius={7} />
    <NativeInput testID={props.testID} masked={props.masked} autoCorrect={false} autoCapitalize="none"
      autoComplete={props.masked ? "off" : undefined} keyboardType={props.url ? "url" : "default"} submitBehavior="submit"
      accessibilityLabel={props.label} placeholder={props.placeholder} value={props.value}
      onChange={({ value }) => props.onChange(value)} onSubmit={props.onSubmit} class="h-full w-full min-w-0 font-mono text-xs" />
  </View>;
}

const sameSelection = (a: WebSearchSelection, b: WebSearchSelection) => a.kind === b.kind && (a.kind !== "provider" || (b.kind === "provider" && a.id === b.id));
const compareProviderNames = (a: ProviderEntry, b: ProviderEntry) => a.provider.name.localeCompare(b.provider.name, undefined, { sensitivity: "base" });
const providerEntries = (snapshot: WebSearchSnapshot): ProviderEntry[] => [
  ...snapshot.providers.map((provider) => ({ provider, access: snapshot.access?.[provider.id] ?? null, usable: true })),
  ...snapshot.connectable.map((provider) => ({ provider, access: snapshot.access?.[provider.id] ?? null, usable: false })),
].sort(compareProviderNames);

function ModeSection(props: { snapshot: WebSearchSnapshot; choose: Choose; testID?: string }) {
  const options = (): ModeOption[] => {
    const disabled = props.snapshot.projectOverride !== null;
    const modes: ModeOption[] = [{ value: "default", label: t("settings.webSearch.option.default"), disabled }];
    if (props.snapshot.providers.length > 0) modes.push({ value: "random", label: t("settings.webSearch.option.random"), disabled });
    modes.push({ value: "off", label: t("settings.webSearch.option.off"), disabled });
    return modes;
  };
  const status = () => {
    const selection = props.snapshot.selection;
    switch (selection.kind) {
      case "default": return t("settings.webSearch.option.defaultDescription");
      case "random": return t("settings.webSearch.option.randomDescription");
      case "off": return t("settings.webSearch.mode.offDescription");
      case "provider": {
        const provider = props.snapshot.providers.find((provider) => provider.id === selection.id);
        return provider ? t("settings.webSearch.mode.providerDescription", { provider: provider.name }) : t("settings.webSearch.mode.missingDescription", { provider: selection.id });
      }
    }
  };
  return (
    <SettingsSection title={t("settings.webSearch.section.provider")} info={t("settings.webSearch.section.providerInfo")} settingsItem="web-search.provider">
      <View class="gap-2">
        <SettingsChipGroup testID={props.testID} accessibilityLabel={t("settings.webSearch.section.provider")} value={props.snapshot.selection.kind} options={options()}
          onChange={(value: ModeValue) => { if (value !== "provider") props.choose({ kind: value }); }} />
        <Text class={SETTINGS_HELPER_CLASS}>{status()}</Text>
        {props.snapshot.projectOverride ? <Text class={`${SETTINGS_HELPER_CLASS} break-all`}>{t("settings.webSearch.state.projectOverride", { path: props.snapshot.projectOverride })}</Text> : null}
      </View>
    </SettingsSection>
  );
}

function ProviderCard(props: { entry: ProviderEntry; snapshot: WebSearchSnapshot; choose: Choose; onOpen: () => void; testID?: string }) {
  const provider = () => props.entry.provider;
  const key = () => props.entry.access?.key;
  const takesKey = () => props.entry.access?.connect?.kind === "key";
  const inUse = () => sameSelection(props.snapshot.selection, { kind: "provider", id: provider().id });
  const muted = () => !props.entry.usable && key()?.kind === "none";
  const pill = () => inUse() ? <SettingsCardPill tone="success">{t("settings.webSearch.card.inUse")}</SettingsCardPill>
    : muted() ? <SettingsCardPill tone="warning">{t(takesKey() ? "settings.webSearch.card.needsKey" : "settings.webSearch.card.needsSetup")}</SettingsCardPill> : null;
  const footer = () => {
    const status = key();
    if (status?.kind === "stored") return t(takesKey() ? "settings.webSearch.keys.saved" : "settings.webSearch.keys.connected");
    if (status?.kind === "env") return t("settings.webSearch.keys.fromEnv", { name: status.name });
    return props.entry.usable && status?.kind === "none" ? t("settings.webSearch.card.keyOptional") : null;
  };
  const actions = (): SettingsCardAction[] => props.entry.usable && !inUse() && !props.snapshot.projectOverride
    ? [{ label: t("settings.webSearch.actions.use"), icon: "check", onSelect: () => props.choose({ kind: "provider", id: provider().id }) }] : [];
  return <SettingsCard testID={props.testID} icon={<SettingsCardIcon name="global" />} title={provider().name} badges={pill()}
    footer={footer() ? <Text class="min-w-0 truncate">{footer()}</Text> : null} muted={muted()} onOpen={props.onOpen} actions={actions()}
    actionsLabel={t("settings.webSearch.card.actions", { provider: provider().name })} />;
}

function ProviderKeyRow(props: { entry: ProviderEntry; access: WebSearchProviderAccess; connect: WebSearchConnectMethod; locked: boolean; host?: WebSearchHost; testID?: string }) {
  const draft = signal("");
  const answers = signal<ReadonlyMap<string, string>>(new Map());
  const busy = signal(false);
  const provider = () => props.entry.provider;
  const takesKey = () => props.connect.kind === "key";
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const complete = () => (!takesKey() || draft().trim() !== "") && props.connect.fields.every((field) => !field.required || Boolean(answers().get(field.key)?.trim()));
  const canSave = () => Boolean(props.host) && !props.locked && !busy() && complete();
  const save = async () => {
    const host = props.host;
    if (!host || !canSave()) return;
    const current = provider();
    const key = takesKey();
    const answer: WebSearchConnectAnswer = Object.fromEntries([...answers()].map(([name, value]) => [name, value.trim()]).filter(([, value]) => value !== ""));
    busy.set(true);
    const ok = await host.saveKey(current.id, { key: key ? draft().trim() : "", answer }).catch(() => false);
    busy.set(false);
    if (ok) {
      draft.set("");
      answers.set(new Map());
      toast.success(key ? t("settings.webSearch.toast.keySaved", { provider: current.name }) : t("settings.webSearch.toast.connected", { provider: current.name }));
    } else {
      toast.error(key ? t("settings.webSearch.toast.keySaveFailed") : t("settings.webSearch.toast.connectFailed", { provider: current.name }));
    }
  };
  const remove = async () => {
    const host = props.host;
    if (!host || busy() || props.access.key.kind !== "stored") return;
    busy.set(true);
    const ok = await host.removeKey(provider().id).catch(() => false);
    busy.set(false);
    if (!ok) toast.error(t("settings.webSearch.toast.keyRemoveFailed"));
  };
  const hint = () => {
    const lines = props.connect.fields.flatMap((field) => [field.description, field.placeholder ? t("settings.webSearch.keys.fieldExample", { example: field.placeholder }) : null]);
    const names = props.access.envNames.join(", ");
    if (names) lines.push(t(takesKey() ? "settings.webSearch.keys.envHint" : "settings.webSearch.keys.envHintForm", { names }));
    return lines.filter(Boolean).map((line) => <Text>{line}</Text>);
  };
  const rowLabel = () => takesKey() ? t("settings.webSearch.keys.label")
    : props.connect.fields.length === 1 ? props.connect.fields[0].label : t("settings.webSearch.keys.connectionLabel");
  const inputs = computed((): KeyInput[] => [
    ...props.connect.fields.map((field) => ({ id: `field-${field.key}`, field: field.key, name: t("settings.webSearch.keys.fieldAria", { provider: provider().name, field: field.label }), placeholder: field.label, url: field.url })),
    ...(takesKey() ? [{ id: "key", field: null, name: t("settings.webSearch.keys.inputAria", { provider: provider().name }), placeholder: t("settings.webSearch.keys.placeholder"), url: false }] : []),
  ]);
  const input = (item: () => KeyInput) => <CredentialInput testID={part(item().id)} label={item().name} placeholder={item().placeholder} masked={item().field === null} url={item().url}
    value={item().field === null ? draft() : answers().get(item().field ?? "") ?? ""} onSubmit={() => void save()}
    onChange={(next) => {
      const { field } = item();
      if (field === null) draft.set(next);
      else answers.update((current) => new Map(current).set(field, next));
    }} />;
  const status = () => props.access.key;
  const stored = () => status().kind === "stored";
  const environmentName = () => {
    const current = status();
    return current.kind === "env" ? current.name : null;
  };
  return <SettingsFieldRow label={rowLabel()} info={hint()}>
    <If when={stored()}>
      <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex-row items-center justify-end gap-2`}>
        <Text class={`${META} text-muted-foreground`}>{t(takesKey() ? "settings.webSearch.keys.saved" : "settings.webSearch.keys.connected")}</Text>
        <Button size="xs" variant="outline" testID={part("remove")} disabled={busy() || !props.host} label={t("settings.webSearch.keys.remove")} onPress={() => void remove()} />
      </View>
    </If>
    <If when={environmentName() !== null}>
      <Text class={`${META} text-muted-foreground`}>{t("settings.webSearch.keys.fromEnv", { name: environmentName() ?? "" })}</Text>
    </If>
    <If when={!stored() && environmentName() === null && !props.locked}>
      <View class={`${SETTINGS_CONTROL_CLUSTER_CLASS} flex-col gap-2`}>
        <Each of={inputs().slice(0, -1)} key={(item) => item.id}>{input}</Each>
        <View class="flex-row items-center gap-2">
          <Each of={inputs().slice(-1)} key={(item) => item.id}>{input}</Each>
          <Button size="xs" testID={part("save")} label={t("settings.webSearch.keys.save")} disabled={!canSave()} onPress={() => void save()} />
        </View>
      </View>
    </If>
  </SettingsFieldRow>;
}

function ProviderDetail(props: { entry: ProviderEntry; snapshot: WebSearchSnapshot; choose: Choose; onBack: () => void; enterpriseMode?: boolean; machineLock?: string | null; host?: WebSearchHost; testID?: string }) {
  const provider = () => props.entry.provider;
  const inUse = () => sameSelection(props.snapshot.selection, { kind: "provider", id: provider().id });
  const locked = () => Boolean(props.enterpriseMode || props.machineLock);
  const line = () => inUse() ? t("settings.webSearch.mode.providerDescription", { provider: provider().name })
    : props.entry.usable ? null
    : t(props.entry.access?.connect?.kind === "form" ? "settings.webSearch.detail.needsSetup" : "settings.webSearch.detail.needsKey", { provider: provider().name });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const connection = () => {
    const access = props.entry.access;
    return access?.connect ? [{ access, connect: access.connect }] : [];
  };
  return <SettingsPageLayout title={provider().name} titleLeading={<SettingsBackButton testID={part("back")} label={t("settings.webSearch.detail.back")} onClick={props.onBack} />} showSaveStatus>
    <SettingsSection>
      <View class="gap-2">
        {line() ? <Text class={`${META} text-foreground`}>{line()}</Text> : null}
        {props.entry.usable && !inUse() ? <Button size="sm" testID={part("use")} disabled={Boolean(props.snapshot.projectOverride)} label={t("settings.webSearch.actions.use")} onPress={() => props.choose({ kind: "provider", id: provider().id })} /> : null}
        {props.snapshot.projectOverride ? <Text class={`${SETTINGS_HELPER_CLASS} break-all`}>{t("settings.webSearch.state.projectOverride", { path: props.snapshot.projectOverride })}</Text> : null}
      </View>
    </SettingsSection>
    <SettingsSection>
      <View class="gap-4">
        {locked() ? <Text class={SETTINGS_HELPER_CLASS}>{props.machineLock ? `${props.machineLock}: ` : ""}{t("settings.webSearch.keys.enterpriseMode")}</Text> : null}
        <If when={props.entry.access === null}><Text class={SETTINGS_HELPER_CLASS}>{t("settings.webSearch.state.keysUnavailable")}</Text></If>
        <If when={props.entry.access !== null && props.entry.access.connect === null}><Text class={SETTINGS_HELPER_CLASS}>{t("settings.webSearch.detail.noKey")}</Text></If>
        <Each of={connection()} key={() => provider().id}>
          {(current) => <ProviderKeyRow entry={props.entry} access={current().access} connect={current().connect} locked={locked()} host={props.host} testID={props.testID} />}
        </Each>
      </View>
    </SettingsSection>
  </SettingsPageLayout>;
}

export function WebSearchPage(props: WebSearchPageProps) {
  const opened = signal<ProviderChoice | null>(null);
  const scope = () => props.scope ?? "";
  const snapshot = computed(() => props.state?.kind === "ready" && props.state.snapshot.scope === scope() ? props.state.snapshot : null);
  const entries = computed(() => { const ready = snapshot(); return ready ? providerEntries(ready) : []; });
  const active = () => opened()?.scope === scope() ? entries().find((entry) => entry.provider.id === opened()?.id) : undefined;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const load = (host: WebSearchHost | undefined) => { void host?.load().catch(() => {}); };
  effect(() => {
    scope();
    const host = props.host;
    untracked(() => load(host));
  });
  const choose = (selection: WebSearchSelection) => {
    const current = snapshot();
    const host = props.host;
    if (!host || !current || current.projectOverride || sameSelection(selection, current.selection)) return;
    const currentScope = scope();
    void host.setSelection(selection).catch(() => false).then((ok) => {
      if (!ok && scope() === currentScope) toast.error(t("settings.webSearch.toast.saveFailed"));
    });
  };
  const ready = () => {
    const current = snapshot();
    return current ? [current] : [];
  };
  const detail = () => {
    const current = snapshot();
    const entry = active();
    return current && entry ? [{ entry, snapshot: current }] : [];
  };
  const failure = () => {
    const state = props.state;
    return !snapshot() && state?.kind === "failed" && state.scope === scope() ? state : null;
  };
  return <View testID={props.testID} class="min-h-0 flex-1">
    <Each of={detail()} key={(current) => current.entry.provider.id}>
      {(current) => <ProviderDetail entry={current().entry} snapshot={current().snapshot} choose={choose} onBack={() => opened.set(null)} host={props.host}
        enterpriseMode={props.enterpriseMode} machineLock={props.machineLock} testID={props.testID} />}
    </Each>
    <If when={detail().length === 0}>
      <SettingsPageLayout title={t("settings.page.webSearch.title")} namedBySidebar showSaveStatus>
        <SettingsProjectSelector {...props.projectSelector} className="ms-auto mb-4 w-56 max-w-full" />
        <Each of={ready()} key={(current) => current.scope}>
          {(current) => <View>
            <ModeSection snapshot={current()} choose={choose} testID={part("mode")} />
            <SettingsSection title={t("settings.webSearch.section.providers")} info={t("settings.webSearch.section.providersInfo")} settingsItem="web-search.providers">
              <If when={entries().length > 0}>
                <View class={SETTINGS_CARD_GRID_CLASS}>
                  <Each of={entries()} key={(entry) => entry.provider.id}>
                    {(entry) => <ProviderCard testID={part(`provider-${entry().provider.id}`)} entry={entry()} snapshot={current()} choose={choose}
                      onOpen={() => opened.set({ scope: scope(), id: entry().provider.id })} />}
                  </Each>
                </View>
              </If>
              <If when={entries().length === 0}><Text class={SETTINGS_HELPER_CLASS}>{t("settings.webSearch.state.noProviders")}</Text></If>
              <If when={current().access === null}><Text class={`${SETTINGS_HELPER_CLASS} mt-3`}>{t("settings.webSearch.state.keysUnavailable")}</Text></If>
            </SettingsSection>
          </View>}
        </Each>
        <If when={failure() !== null}>
          <SettingsSection>
            <View class="flex-row flex-wrap items-center gap-3">
              <Text class={`${META} text-status-error`}>{t(failure()?.needsUpdate ? "settings.machines.error.needs_update" : "settings.webSearch.state.loadFailed")}</Text>
              <Button testID={part("retry")} variant="outline" size="xs" label={t("settings.webSearch.actions.retry")} disabled={!props.host} onPress={() => load(props.host)} />
            </View>
          </SettingsSection>
        </If>
        <If when={!snapshot() && failure() === null}><SettingsSection><Text class={SETTINGS_HELPER_CLASS}>{t("settings.webSearch.state.loading")}</Text></SettingsSection></If>
      </SettingsPageLayout>
    </If>
  </View>;
}
