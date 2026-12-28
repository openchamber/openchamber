import { cleanup, computed, effect, Image, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { CustomProviderPersistPlan, ProviderConfigScope } from "@/components/sections/providers/custom-provider-form";
import { splitConnectableProviders, type ConnectableProvider } from "@/components/sections/providers/connectableProviders";
import type { DisabledProviderList } from "@/components/sections/providers/providerPolicy";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { Model, Provider } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ClassificationProvidersPage } from "./classification-providers-page";
import { CustomProviderForm } from "./custom-provider-form";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MachineProviderDiscovery } from "./machine-provider-discovery";
import { MachineProviderLabels } from "./machine-provider-labels";
import { MachineProviderLogoControl } from "./machine-provider-logo-control";
import { ProviderAccountSwitchToggle } from "./provider-account-switch-toggle";
import { ProviderAccounts } from "./provider-accounts";
import { ProviderAuthMethodCards } from "./provider-auth-method-cards";
import { ProviderAuthMethodsLoading } from "./provider-auth-methods-loading";
import { ProviderConnectPicker } from "./provider-connect-picker";
import { ProviderGrid, type ProviderGridProps } from "./provider-grid";
import { ProviderLogoImageControl } from "./provider-logo-image-control";
import { ProviderPageActions } from "./provider-page-actions";
import { SettingsBackButton } from "./settings-cards";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsProviderLogo } from "./settings-provider-logo";
import { SettingsPageLayout } from "./settings-page-layout";
import { SettingsSection } from "./settings-section";
import { toast } from "./toast";

type Grid = Parameters<typeof ProviderGrid>[0];
type Auth = Parameters<typeof ProviderAuthMethodCards>[0];
type AuthResult = Pick<Auth, "integrationId" | "showApiKey" | "keyMethod" | "signInIntegrationId" | "signInMethods" | "credentials"> & Partial<Pick<Auth, "accounts" | "inUseWithoutCredential">>;
type CustomForm = Parameters<typeof CustomProviderForm>[0];
type PageActions = Parameters<typeof ProviderPageActions>[0];
type Classification = Omit<Parameters<typeof ClassificationProvidersPage>[0], "titleLeading" | "onOpenProvider" | "testID">;
type CatalogProvider = Provider & { models: Model[] };

export type ProviderModelDetails = {
  context?: string;
  output?: string;
  tools?: boolean;
  reasoning?: boolean;
  attachment?: boolean;
};

export type ProviderPageDetails = {
  sources?: PageActions["removableFrom"];
  configuredIn?: readonly ("settings.providers.page.connectionDetails.source.userConfig" | "settings.providers.page.connectionDetails.source.projectConfig" | "settings.providers.page.connectionDetails.source.customConfig")[];
  editable?: { kind: "local"; initial: NonNullable<CustomForm["initialValues"]>; scope: ProviderConfigScope; allowExistingAuth: boolean } | { kind: "machine" };
  auth?: AuthResult;
  environmentConnections?: Parameters<typeof ProviderAccounts>[0]["connections"];
  activeAccount?: Auth["accounts"];
  accountSwitching?: Pick<Parameters<typeof ProviderAccountSwitchToggle>[0], "borrows" | "enabled" | "pending" | "error" | "onEnabledChange"> & { count: number };
  showModels?: boolean;
  showEmptyModels?: boolean;
  canHideModels?: boolean;
  modelDetails?: ReadonlyMap<string, ProviderModelDetails>;
  localLogo?: Omit<Parameters<typeof ProviderLogoImageControl>[0], "preview"> & { stored: boolean };
  machineLogo?: Parameters<typeof MachineProviderLogoControl>[0];
  showLogo?: boolean;
};

type Visibility = {
  saving: boolean;
  saveFailed: boolean;
  hiddenModels: readonly { providerID: string; modelID: string }[];
  set: (providerId: string, modelIds: string[], mode: "show" | "hide" | "replace") => void | Promise<void>;
};

type LocalEdit = Extract<ProviderPageDetails["editable"], { kind: "local" }>;

type PageView = { key: string; kind: "grid" | "classification" | "provider" | "connect"; id: string };

type PageTarget = { kind: "grid" | "classification" } | { kind: "provider" | "connect"; id: string };

export type ProvidersPageProps = {
  directory?: string | null;
  runtimeKey?: string;
  reloadRevision?: number;
  remote?: boolean;
  mobile?: boolean;
  vscode?: boolean;
  machineLock?: string | null;
  enterprise?: Grid["enterprise"];
  gridDetails?: Grid["details"];
  providers?: readonly CatalogProvider[];
  catalog?: Grid["catalog"];
  catalogProviders?: CustomForm["catalogProviders"];
  connectableProviders?: readonly ConnectableProvider[] | null;
  integrationsLoadFailed?: boolean;
  classification?: Classification;
  classificationStatus?: ProviderGridProps["classificationStatus"];
  projectSelector?: ProviderGridProps["projectSelector"];
  disabledProviders?: DisabledProviderList;
  details?: ReadonlyMap<string, ProviderPageDetails>;
  candidateAuth?: ReadonlyMap<string, AuthResult>;
  visibility?: Visibility;
  request?: PageTarget;
  onRequestHandled?: () => void;
  onSelectProvider?: (providerId: string) => void;
  updateDisabledProvider?: (providerId: string, disabled: boolean) => Promise<boolean>;
  connectKey?: Auth["connectKey"];
  onAuthSaved?: (providerId: string) => void;
  onRemoveSettled?: (providerId: string, removed: boolean, directory: string | null) => void;
  onMachineLabelsSaved?: (providerId: string) => void;
  persistCustom?: (plan: CustomProviderPersistPlan, scope: ProviderConfigScope, onKeyFailure: () => void) => Promise<"saved" | "stale">;
  disconnectCustom?: (providerId: string) => Promise<void>;
  testID?: string;
};

const INITIAL_DISABLED: DisabledProviderList = { status: "pending", ids: [] };
const NO_IDS: ReadonlySet<string> = new Set();
const GRID_TARGET: PageTarget = { kind: "grid" };
const CONNECT_TARGET: PageTarget = { kind: "connect", id: "" };
const CUSTOM = "__custom_provider__";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
// React sets the provider subtitle with typography-settings-description (line-height 1.5 = 18.75px).
// pt-[0.25rem]: the engine puts a 12.5px line at the top of its 18.75px box; React's description sits 4px lower.
const DESCRIPTION = "text-[12.5px] leading-[18.75px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[21px] pt-[4px] text-muted-foreground";

function fallbackAuth(id: string): AuthResult {
  return { integrationId: id, signInIntegrationId: id, showApiKey: true, keyMethod: undefined, signInMethods: [], credentials: [] };
}

export function ProvidersPage(props: ProvidersPageProps) {
  const target = signal<PageTarget>(props.request ?? GRID_TARGET);
  const editing = signal<{ local?: LocalEdit } | null>(null);
  const query = signal("");
  const busy = signal(false);
  const keyFailed = signal<string | null>(null);
  const directory = () => props.directory ?? null;
  const scope = computed(() => JSON.stringify([props.runtimeKey, directory()]));
  const disabled = () => props.disabledProviders ?? INITIAL_DISABLED;
  const canDisable = () => disabled().status === "ready";
  const locked = () => Boolean(props.enterprise?.locked || props.machineLock);
  const lockReason = () => props.remote && locked() ? t("settings.providers.enterpriseMode") : !canDisable() ? t("common.unavailable") : undefined;
  const authLoading = () => !props.catalog && !props.integrationsLoadFailed;
  const providers = () => props.providers ?? [];
  const providerIds = computed(() => new Set(providers().map(({ id }) => id)));
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  let lastScope = scope();
  let selection = 0;

  const navigate = (next: PageTarget) => {
    selection++;
    stopEditing();
    query.set("");
    target.set(next);
    if (next.kind === "provider") props.onSelectProvider?.(next.id);
  };
  function stopEditing() {
    editing.set(null);
    keyFailed.set(null);
  }
  const startEditing = (editable: NonNullable<ProviderPageDetails["editable"]>) => {
    keyFailed.set(null);
    editing.set(editable.kind === "local" ? { local: editable } : {});
  };
  effect(() => {
    const current = scope();
    if (lastScope === current) return;
    lastScope = current;
    busy.set(false);
    navigate(GRID_TARGET);
  });
  effect(() => {
    const request = props.request;
    if (!request) return;
    navigate(request);
    props.onRequestHandled?.();
  });
  effect(() => {
    const page = target();
    const candidates = props.connectableProviders;
    if (page.kind === "connect" && page.id && page.id !== CUSTOM && candidates?.length && !candidates.some(({ id }) => id === page.id)) {
      navigate(CONNECT_TARGET);
    }
  });

  const back = (to: PageTarget = GRID_TARGET) => <SettingsBackButton label={t("settings.providers.page.back")} onClick={() => navigate(to)} testID={part("back")} />;
  const authSaved = (id: string) => {
    props.onAuthSaved?.(id);
    navigate({ kind: "provider", id });
  };

  const setDisabled = async (id: string, disable: boolean) => {
    if ((locked() && props.remote) || !canDisable()) return;
    const location = scope();
    try {
      if (!await props.updateDisabledProvider?.(id, disable) || scope() !== location) return;
      if (disable) navigate(GRID_TARGET);
      toast.success(t(disable ? "settings.providers.disabled.toast.disabled" : "settings.providers.disabled.toast.enabled", { provider: id }));
    } catch (error) {
      if (scope() === location) toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const persist = async (plan: CustomProviderPersistPlan, configScope: ProviderConfigScope) => {
    if (!props.persistCustom || locked() || busy()) return;
    const location = scope();
    const page = selection;
    busy.set(true);
    keyFailed.set(null);
    try {
      const result = await props.persistCustom(plan, configScope, () => {
        if (scope() === location && selection === page) keyFailed.set(plan.providerID);
      });
      if (scope() !== location || selection !== page) return;
      if (result === "saved") {
        toast.success(t("settings.providers.page.toast.customProviderSaved", { provider: plan.name }));
        authSaved(plan.providerID);
      }
    } catch (error) {
      if (scope() === location && selection === page) toast.error(error instanceof Error && error.message ? error.message : t("settings.providers.page.toast.customProviderSaveFailed"));
    } finally {
      if (scope() === location) busy.set(false);
    }
  };

  const disconnect = async (id: string) => {
    if (!props.disconnectCustom || locked() || busy()) return;
    const location = scope();
    const page = selection;
    busy.set(true);
    try {
      await props.disconnectCustom(id);
      if (scope() !== location || selection !== page) return;
      toast.success(t("settings.providers.page.toast.providerDisconnected"));
    } catch {
      if (scope() === location && selection === page) toast.error(t("settings.providers.page.toast.providerDisconnectFailed"));
    } finally {
      if (scope() === location) busy.set(false);
    }
    if (scope() !== location || selection !== page) return;
    stopEditing();
    if (target().kind === "connect") navigate(CONNECT_TARGET);
  };

  const view = computed((): PageView => {
    const page = target();
    if (page.kind === "classification") return { key: `classification:${scope()}`, kind: "classification", id: "" };
    if (page.kind === "connect" && !locked()) return { key: `connect:${scope()}:${page.id}`, kind: "connect", id: page.id };
    if (page.kind === "provider" && providerIds().has(page.id)) return { key: `provider:${scope()}:${page.id}`, kind: "provider", id: page.id };
    return { key: "grid", kind: "grid", id: "" };
  });

  const authCards = (id: string, data: () => AuthResult) => {
    const shown = untracked(view).key;
    const location = untracked(scope);
    let mounted = true;
    cleanup(() => { mounted = false; });
    const onSaved = () => {
      if (mounted && view().key === shown) authSaved(id);
    };
    return (
      <ProviderAuthMethodCards
        integrationId={data().integrationId}
        showApiKey={data().showApiKey}
        keyMethod={data().keyMethod}
        signInIntegrationId={data().signInIntegrationId}
        signInMethods={data().signInMethods}
        credentials={data().credentials}
        accounts={data().accounts}
        inUseWithoutCredential={data().inUseWithoutCredential}
        directory={directory()}
        canAdd={!locked()}
        connectKey={async (request: Parameters<Auth["connectKey"]>[0]) => {
          if (locked() || scope() !== location || !props.connectKey) throw new Error(t("common.unavailable"));
          await props.connectKey(request);
        }}
        onKeySaved={onSaved}
        onSignedIn={onSaved}
        testID={part("auth")}
      />
    );
  };

  const customForm = (edit?: LocalEdit, id?: string) => {
    const allowExistingAuth = () => {
      const editable = id ? props.details?.get(id)?.editable : undefined;
      return editable?.kind === "local" ? editable.allowExistingAuth : edit?.allowExistingAuth;
    };
    return (
      <CustomProviderForm
        testID={part("custom")}
        mode={edit ? "edit" : "create"}
        directory={directory()}
        remote={props.remote}
        existingProviderIDs={providerIds()}
        catalogProviders={props.catalogProviders ?? (props.integrationsLoadFailed ? "failed" : "loading")}
        initialValues={edit?.initial}
        allowExistingAuth={allowExistingAuth()}
        busy={busy()}
        authFailureHint={keyFailed() ? t("settings.providers.page.custom.authFailure.keyAfterConfig") : null}
        onCancel={() => edit ? stopEditing() : navigate(CONNECT_TARGET)}
        onOpenSavedProvider={(saved: string) => navigate({ kind: "provider", id: saved })}
        onDisconnect={id || keyFailed() ? () => void disconnect(id ?? keyFailed() ?? "") : undefined}
        onSubmit={(plan: CustomProviderPersistPlan) => persist(plan, edit?.scope ?? "user")}
      />
    );
  };

  const connect = (id: string) => {
    const isCustom = id === CUSTOM;
    const title = () => !id || isCustom
      ? t("settings.providers.page.connect.title")
      : props.connectableProviders?.find((entry) => entry.id === id)?.name ?? id;
    const leading = id && !isCustom
      ? <View class="flex-row items-center gap-2">{back(CONNECT_TARGET)}<SettingsProviderLogo providerId={id} class="size-5 shrink-0" /></View>
      : back(id ? CONNECT_TARGET : GRID_TARGET);
    return (
      <View testID={part(!id ? "picker" : isCustom ? "create" : "candidate")} class="min-h-0 flex-1">
        <SettingsPageLayout title={title()} titleLeading={leading} showSaveStatus={false}>
          <If when={!id}>
            <ProviderConnectPicker
              providers={props.connectableProviders ?? null}
              splitConnectableProviders={splitConnectableProviders}
              loadFailed={props.integrationsLoadFailed ?? false}
              onSelect={(picked: string) => navigate({ kind: "connect", id: picked })}
              onSelectCustom={props.remote && !canDisable() ? null : () => navigate({ kind: "connect", id: CUSTOM })}
              testID={part("connect-list")}
            />
          </If>
          <If when={isCustom}>{customForm()}</If>
          <If when={Boolean(id) && !isCustom}>
            <SettingsSection title={t("settings.providers.page.auth.title")} settingsItem="providers.auth" contentClass="gap-4">
              <If when={authLoading()}><Text class={META}>{t("settings.providers.page.auth.loadingMethods")}</Text></If>
              <If when={!authLoading()}>{authCards(id, () => props.candidateAuth?.get(id) ?? fallbackAuth(id))}</If>
            </SettingsSection>
          </If>
        </SettingsPageLayout>
      </View>
    );
  };

  const models = (id: string, provider: () => CatalogProvider, details: () => ProviderPageDetails | undefined) => {
    const rows = computed(() => rankByQuery(provider().models, query(), (model) => [model.name, model.id]));
    const empty = () => provider().models.length === 0;
    const canHide = () => Boolean(details()?.canHideModels && props.visibility);
    const update = (ids: string[], mode: "hide" | "show" | "replace") => void props.visibility?.set(id, ids, mode);
    const accessory = () => <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{`(${provider().models.length})`}</Text>;
    return (
      <>
        <If when={empty() && (details()?.showEmptyModels ?? details()?.showModels)}>
          <SettingsSection title={t("settings.providers.page.models.title")} titleAccessory={accessory()} settingsItem="providers.models">
            <Text class={META}>{t("settings.providers.page.models.none")}</Text>
          </SettingsSection>
        </If>
        <If when={!empty() && details()?.showModels !== false}>
          <SettingsSection
            title={t("settings.providers.page.models.title")}
            titleAccessory={accessory()}
            settingsItem="providers.models"
            headerAction={canHide() ? (
              <View class="flex-row items-center gap-1">
                <Button variant="outline" size="xs" class="font-normal" disabled={props.visibility?.saving} testID={part("hide-all")} label={t("settings.providers.page.actions.hideAll")} onPress={() => update(provider().models.map((model) => model.id).filter(Boolean), "replace")} />
                <Button variant="outline" size="xs" class="font-normal" disabled={props.visibility?.saving} testID={part("show-all")} label={t("settings.providers.page.actions.showAll")} onPress={() => update([], "replace")} />
              </View>
            ) : null}
          >
            <If when={props.visibility?.saveFailed}><Text role="alert" class={META}>{t("settings.common.status.saveFailed")}</Text></If>
            <View class="relative mb-2">
              <Input testID={part("model-filter")} value={query()} onChange={(value: string) => query.set(value)} placeholder={t("settings.providers.page.models.filterPlaceholder")} class="h-7 ps-8 w-full" />
              <View class="pointer-events-none absolute inset-y-0 inset-s-2 justify-center" accessibilityElementsHidden>
                <Icon name="search" class="size-3.5 text-muted-foreground" />
              </View>
            </View>
            <If when={rows().length === 0}><Text class={`${META} py-4 text-center`}>{t("settings.providers.page.models.noModelsMatchFilter")}</Text></If>
            <View>
              <Each of={rows()} key={(model) => model.id}>
                {(model, index) => {
                  const key = model().id;
                  const hidden = () => canHide() && props.visibility?.hiddenModels.some((entry) => entry.providerID === id && entry.modelID === key);
                  const iconLabel = () => t(hidden() ? "settings.providers.page.models.actions.showModel" : "settings.providers.page.models.actions.hideModel");
                  return (
                    <View testID={part(`model-${key}`)} class={`flex-row items-center gap-3 py-1.5 ${index() ? "border-t border-surface-subtle" : ""}`} style={{ opacity: hidden() ? 0.5 : 1 }}>
                      <Text class="min-w-0 flex-1 truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{model().name || key}</Text>
                      <View class="flex-row items-center gap-2 shrink-0">
                        <ModelBadges data={details()?.modelDetails?.get(key)} mobile={props.mobile} />
                        <If when={canHide()}>
                          <View role="button" focusable testID={part(`visibility-${key}`)} accessibilityLabel={iconLabel()} disabled={props.visibility?.saving}
                            tooltip={<Text>{t(hidden() ? "settings.providers.page.models.actions.showModelInSelectors" : "settings.providers.page.models.actions.hideModelFromSelectors")}</Text>}
                            class="size-6 items-center justify-center rounded text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground"
                            onPress={() => update([key], hidden() ? "show" : "hide")}>
                            <Icon name={hidden() ? "eye-off" : "eye"} class="size-3.5" />
                          </View>
                        </If>
                      </View>
                    </View>
                  );
                }}
              </Each>
            </View>
          </SettingsSection>
        </If>
      </>
    );
  };

  const detail = (id: string) => {
    const location = untracked(scope);
    const opened = untracked(() => ({ runtime: props.runtimeKey, directory: directory() }));
    let latest = untracked(providers).find((entry) => entry.id === id);
    const provider = (): CatalogProvider => {
      latest = providers().find((entry) => entry.id === id) ?? latest;
      return latest ?? { id, name: id, activation: "enabled", package: "", models: [] };
    };
    const name = () => provider().name || id;
    const data = () => props.details?.get(id);
    const canWrite = () => !locked() && (!props.remote || canDisable());
    const canEdit = () => canWrite() && Boolean(data()?.editable);
    const configSources = () => data()?.configuredIn ?? [];
    const accounts = () => data()?.activeAccount ?? data()?.auth?.accounts;
    const isEditing = () => editing() !== null && canEdit();
    const leading = () => (
      <View class="flex-row items-center gap-2">
        {back()}
        <If when={props.remote && data()?.machineLogo?.preview}>
          <Image src={data()?.machineLogo?.preview ?? ""} class="size-5 shrink-0" />
        </If>
        <If when={!(props.remote && data()?.machineLogo?.preview)}>
          <SettingsProviderLogo providerId={id} ignoreCustomIcon={props.remote} class="size-5 shrink-0" />
        </If>
      </View>
    );
    const description = () => (
      <Text class={DESCRIPTION}><Text class="font-mono">{id}</Text>{configSources().length ? ` · ${t("settings.providers.page.configuredIn", { sources: configSources().map((key) => t(key)).join(", ") })}` : ""}</Text>
    );
    const editor = () => {
      const local = untracked(editing)?.local;
      return (
        <View testID={part("edit")} class="min-h-0 flex-1">
          <SettingsPageLayout title={name()} titleLeading={leading()} description={local ? description() : undefined} showSaveStatus={false}>
            <If when={local !== undefined}>{customForm(local, id)}</If>
            <If when={local === undefined && directory()}>
              <MachineProviderLabels
                testID={part("labels")}
                directory={directory() ?? ""}
                providerId={id}
                onCancel={stopEditing}
                onSaved={() => {
                  if (scope() !== location) return;
                  stopEditing();
                  props.onMachineLabelsSaved?.(id);
                }}
              />
            </If>
          </SettingsPageLayout>
        </View>
      );
    };
    const accountsSection = () => (
      <SettingsSection title={t("settings.providers.accounts.title")} info={t("settings.providers.accounts.info")} settingsItem="providers.auth" contentClass="gap-4" headerAction={(
        <ProviderPageActions
          testID={part("actions")}
          providerId={id}
          providerName={name()}
          directory={directory()}
          removableFrom={canWrite() && configSources().length ? data()?.sources ?? null : null}
          onEdit={canEdit() ? () => {
            const editable = data()?.editable;
            if (editable) startEditing(editable);
          } : null}
          onDisable={canDisable() ? () => void setDisabled(id, true) : null}
          toggleLockReason={lockReason()}
          onRemoveSettled={(removed: boolean) => {
            if (props.runtimeKey !== opened.runtime) return;
            if (removed && scope() === location) navigate(GRID_TARGET);
            props.onRemoveSettled?.(id, removed, opened.directory);
          }}
        />
      )}>
        <If when={data()?.environmentConnections?.length && accounts()}>
          <ProviderAccounts
            testID={part("environment")}
            connections={data()?.environmentConnections ?? []}
            activeId={accounts()?.activeId ?? null}
            unusedIds={accounts()?.unusedIds ?? NO_IDS}
            busyId={accounts()?.busyId ?? null}
            canSwitch={false}
            showActive={false}
            onActivate={(account) => accounts()?.onActivate(account)}
            onRename={(account, label) => accounts()?.onRename(account, label)}
            onRemove={(account) => accounts()?.onRemove(account)}
          />
        </If>
        <If when={authLoading()}><ProviderAuthMethodsLoading integrationId={id} canAdd={!locked()} /></If>
        <If when={!authLoading()}>{authCards(id, () => data()?.auth ?? fallbackAuth(id))}</If>
        <If when={(data()?.accountSwitching?.count ?? 0) > 0 && !props.vscode}>
          <ProviderAccountSwitchToggle
            testID={part("account-switch")}
            directory={directory()}
            providerId={id}
            accountCount={data()?.accountSwitching?.count ?? 0}
            borrows={data()?.accountSwitching?.borrows ?? false}
            enabled={data()?.accountSwitching?.enabled}
            pending={data()?.accountSwitching?.pending}
            error={data()?.accountSwitching?.error}
            onEnabledChange={(enabled) => data()?.accountSwitching?.onEnabledChange?.(enabled)}
          />
        </If>
        <If when={locked()}><Text class={META}>{props.machineLock ? `${props.machineLock}: ` : ""}{t("settings.providers.enterpriseMode")}</Text></If>
      </SettingsSection>
    );
    return (
      <>
        <If when={isEditing()}>{editor()}</If>
        <If when={!isEditing()}>
          <View testID={part("detail")} class="min-h-0 flex-1">
            <SettingsPageLayout title={name()} titleLeading={leading()} description={description()} showSaveStatus={false}>
              {accountsSection()}
              <If when={props.remote && directory() && canEdit()}>
                <MachineProviderDiscovery testID={part("discovery")} directory={directory() ?? ""} providerId={id} />
              </If>
              <If when={data()?.showLogo}>
                <SettingsSection title={t("settings.providers.page.logo.title")} info={t("settings.providers.page.logo.info")} settingsItem="providers.logo">
                  <If when={props.remote && data()?.machineLogo}>
                    <MachineProviderLogoControl
                      testID={part("machine-logo")}
                      preview={data()?.machineLogo?.preview}
                      exists={data()?.machineLogo?.exists}
                      busy={data()?.machineLogo?.busy}
                      failed={data()?.machineLogo?.failed}
                      save={data()?.machineLogo?.save}
                    />
                  </If>
                  <If when={!props.remote && data()?.localLogo}>
                    <ProviderLogoImageControl
                      testID={part("logo")}
                      preview={data()?.localLogo?.stored ? <SettingsProviderLogo providerId={id} alt="" class="size-5" /> : null}
                      busy={data()?.localLogo?.busy}
                      onPick={(file) => data()?.localLogo?.onPick(file)}
                      onRemove={() => data()?.localLogo?.onRemove()}
                    />
                  </If>
                </SettingsSection>
              </If>
              {models(id, provider, data)}
            </SettingsPageLayout>
          </View>
        </If>
      </>
    );
  };

  const grid = () => (
    <ProviderGrid
      providers={providers()}
      catalog={props.catalog ?? null}
      directory={directory()}
      runtimeKey={props.runtimeKey ?? ""}
      reloadRevision={props.reloadRevision ?? 0}
      onSelect={(id: string) => navigate({ kind: "provider", id })}
      onConnect={() => navigate(CONNECT_TARGET)}
      onOpenClassification={() => navigate({ kind: "classification" })}
      classificationStatus={props.classificationStatus}
      projectSelector={props.projectSelector}
      disabledProviders={disabled()}
      enterprise={props.enterprise}
      machineLock={props.machineLock}
      details={props.gridDetails}
      toggleLockReason={lockReason()}
      requestedProviderId={requestedId()}
      onEnableProvider={(id: string) => void setDisabled(id, false)}
      testID={part("grid")}
    />
  );
  const requestedId = () => {
    const page = target();
    return page.kind === "provider" ? page.id : "";
  };

  const classification = () => (
    <ClassificationProvidersPage
      routing={props.classification?.routing}
      sourceNames={props.classification?.sourceNames}
      directory={props.classification?.directory}
      titleLeading={back()}
      hubLocked={props.enterprise?.locked}
      remoteTarget={props.remote}
      onOpenProvider={(id: string) => navigate(providerIds().has(id) ? { kind: "provider", id } : { kind: "connect", id })}
      testID={part("classification")}
    />
  );

  return (
    <Each of={[view()]} key={(entry) => entry.key}>{(entry) => {
      const { kind, id } = untracked(entry);
      if (kind === "classification") return classification();
      if (kind === "connect") return connect(id);
      return kind === "provider" ? detail(id) : grid();
    }}</Each>
  );
}

function ModelBadges(props: { data?: ProviderModelDetails; mobile?: boolean }) {
  const data = () => props.data;
  const tokenSummary = () => [
    data()?.context ? `${data()?.context} ${t("settings.providers.page.models.tokenBadge.context")}` : null,
    data()?.output ? `${data()?.output} ${t("settings.providers.page.models.tokenBadge.output")}` : null,
  ].filter(Boolean).join(" · ");
  const capabilities = computed(() => [
    data()?.tools ? { icon: "tools", key: "settings.providers.page.models.capability.toolCalling" } as const : null,
    data()?.reasoning ? { icon: "brain-ai-3", key: "settings.providers.page.models.capability.reasoning" } as const : null,
    data()?.attachment ? { icon: "file-image", key: "settings.providers.page.models.capability.imageInput" } as const : null,
  ].filter((entry) => entry !== null));
  const render = (mobile: boolean): JSX.Element => (
    <View class={mobile ? "gap-1.5" : "flex-row items-center gap-2 shrink-0"}>
      {tokenSummary() ? <Text class={mobile ? "font-medium" : "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground bg-tile-inset rounded px-1.5 py-0.5"}>{tokenSummary()}</Text> : null}
      {capabilities().length > 0 ? (
        <View class={mobile ? "gap-1.5" : "flex-row items-center gap-1 shrink-0"}>
          {capabilities().map(({ icon, key }) => (
            <View class={mobile ? "flex-row items-center gap-1.5" : "size-5 rounded items-center justify-center text-muted-foreground bg-tile-inset"} accessibilityLabel={t(key)}>
              <Icon name={icon} class={mobile ? "size-3.5" : "size-3"} />
              {mobile ? <Text>{t(key)}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
  return () => !tokenSummary() && capabilities().length === 0 ? null : props.mobile ? <SettingsInfoHint className="size-6">{render(true)}</SettingsInfoHint> : render(false);
}
