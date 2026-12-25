import { computed, signal, Text, untracked, View } from "nsh";

import type { IntegrationCatalogStatusTone } from "@/components/sections/integrations/IntegrationCatalogCard";
import type { IntegrationKeyRequest } from "@/components/sections/providers/ProviderApiKeyForm";
import { connectionNeedsAuth } from "@/components/sections/providers/providerAuth";
import type { AccountRenewState, CredentialConnection, SignInMethod } from "@/components/sections/providers/providerAuth";
import type { IntegrationKeyMethod } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { IntegrationCatalogCard } from "./integration-catalog-card";
import { ProviderAccounts } from "./provider-accounts";
import { ProviderApiKeyForm } from "./provider-api-key-form";
import { ProviderOAuthMethods } from "./provider-o-auth-methods";
import type { ProviderOAuthIntegrationClient } from "./provider-o-auth-methods";

type CredentialMethod = CredentialConnection["method"];

type MethodStatus = { label: string; tone: IntegrationCatalogStatusTone };

export type ProviderAuthAccounts = {
  activeId: string | null;
  unusedIds: ReadonlySet<string>;
  busyId: string | null;
  renewingId?: string | null;
  renewStates?: Readonly<Record<string, AccountRenewState>>;
  canSwitch: boolean;
  showActive: boolean;
  onActivate: (account: CredentialConnection) => void;
  onRename: (account: CredentialConnection, label: string) => void;
  onRemove: (account: CredentialConnection) => void;
  onRenew?: (account: CredentialConnection) => void;
  onReplacedAccount?: (oldAccount: CredentialConnection) => void | Promise<void>;
};

export type ProviderAuthMethodCardsProps = {
  integrationId: string;
  showApiKey: boolean;
  keyMethod: IntegrationKeyMethod | undefined;
  signInIntegrationId: string;
  signInMethods: readonly SignInMethod[];
  credentials: readonly CredentialConnection[];
  accounts?: ProviderAuthAccounts;
  inUseWithoutCredential?: CredentialMethod | null;
  canAdd: boolean;
  directory: string | null;
  integrationClient?: ProviderOAuthIntegrationClient;
  connectKey: (request: IntegrationKeyRequest) => Promise<void>;
  onKeySaved: () => void;
  onSignedIn: () => void | Promise<void>;
  testID?: string;
};

const NO_IDS: ReadonlySet<string> = new Set();

const part = (testID: string | undefined, suffix: string) => (testID ? `${testID}-${suffix}` : undefined);

const methodIcon = (kind: CredentialMethod) => {
  switch (kind) {
    case "key":
      return <Icon name="key" class="size-5 text-foreground" />;
    case "oauth":
      return <Icon name="user-3" class="size-5 text-foreground" />;
    default:
      return <Icon name="terminal-box" class="size-5 text-foreground" />;
  }
};

export function ProviderAuthMethodCards(props: ProviderAuthMethodCardsProps) {
  const oauthMethods = () => props.signInMethods.filter((method) => method.type === "oauth");
  const externalMethods = () => props.signInMethods.filter((method) => method.type === "external");
  const kinds = computed((): CredentialMethod[] =>
    (
      [props.showApiKey ? "key" : null, oauthMethods().length > 0 ? "oauth" : null, externalMethods().length > 0 ? "external" : null] satisfies Array<
        CredentialMethod | null
      >
    )
      .filter((kind): kind is CredentialMethod => kind !== null)
      .filter((kind) => props.canAdd || props.credentials.some((credential) => credential.method === kind)));
  const inUseKind = () => {
    const without = props.inUseWithoutCredential ?? null;
    return without !== null && !kinds().includes(without) && kinds().includes("key") ? "key" : without;
  };
  const initialKinds = kinds();
  const openKinds = signal<ReadonlySet<CredentialMethod>>(new Set(initialKinds.length === 1 ? initialKinds : []));
  const addingKinds = signal<ReadonlySet<CredentialMethod>>(new Set());
  const replacingAccount = signal<{ account: CredentialConnection; methodID?: string } | null>(null);
  const replaceFlowActive = signal(false);

  const stopAdding = (kind: CredentialMethod) => {
    const next = new Set(addingKinds());
    next.delete(kind);
    addingKinds.set(next);
  };

  const setOpen = (kind: CredentialMethod, open: boolean) => {
    const next = new Set(openKinds());
    if (open) next.add(kind);
    else next.delete(kind);
    openKinds.set(next);
    if (!open) {
      stopAdding(kind);
      if (kind === "oauth") {
        replacingAccount.set(null);
        replaceFlowActive.set(false);
      }
    }
  };

  const statusOf = (kind: CredentialMethod, stored: readonly CredentialConnection[]): MethodStatus => {
    if (stored.some(connectionNeedsAuth)) return { label: t("settings.providers.card.status.reauthNeeded"), tone: "warning" };
    if (stored.some((credential) => credential.id === props.accounts?.activeId) || inUseKind() === kind) {
      return { label: t("settings.providers.methods.status.inUse"), tone: "success" };
    }
    if (stored.length > 0) return { label: t("settings.providers.methods.status.notInUse"), tone: "neutral" };
    return { label: t("settings.providers.methods.status.notConnected"), tone: "neutral" };
  };

  const replaceForm = (target: CredentialConnection, methodID: string | undefined) => {
    const methods = computed(() => {
      const matched = methodID ? oauthMethods().filter((method) => method.id === methodID) : [];
      return matched.length > 0 ? matched : oauthMethods();
    });
    const finishers = () => ({ accounts: props.accounts, onSignedIn: props.onSignedIn });
    let started = untracked(finishers);
    return (
      <View testID={part(props.testID, "replace")} class="gap-2.5 pt-1">
        <View class="flex items-center justify-between gap-2">
          <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t("settings.providers.accounts.signInAgainFor", { account: target.label })}
          </Text>
          <If when={methods().length > 1 && !replaceFlowActive()}>
            <Button
              testID={part(props.testID, "replace-cancel")}
              variant="ghost"
              size="xs"
              class="shrink-0 font-normal"
              onPress={() => replacingAccount.set(null)}
              label={t("settings.providers.page.actions.cancel")}
            />
          </If>
        </View>
        <ProviderOAuthMethods
          testID={part(props.testID, "replace-sign-in")}
          integrationId={props.signInIntegrationId}
          methods={methods()}
          directory={props.directory}
          integrationClient={props.integrationClient}
          label={target.label}
          autoStart={methods().length === 1}
          showStartButton={methods().length > 1}
          connectLabel={t("settings.providers.accounts.signInAgain")}
          showMethodLabels={methods().length > 1}
          onActiveChange={(active: boolean) => {
            if (active) started = untracked(finishers);
            replaceFlowActive.set(active);
          }}
          onCancel={() => {
            replaceFlowActive.set(false);
            replacingAccount.set(null);
          }}
          onConnected={async () => {
            const { accounts, onSignedIn } = started;
            replaceFlowActive.set(false);
            replacingAccount.set(null);
            if (accounts?.onReplacedAccount) await accounts.onReplacedAccount(target);
            else await onSignedIn();
          }}
        />
      </View>
    );
  };

  const replacing = computed(() => {
    const current = replacingAccount();
    return current ? [{ ...current, key: `${props.signInIntegrationId}:replace:${current.account.id}` }] : [];
  });

  const renderAddForm = (kind: CredentialMethod, hasAccounts: () => boolean) => {
    const replaces = () => kind === "oauth" && replacingAccount() !== null;
    const offersAnother = () => !replaces() && hasAccounts() && !addingKinds().has(kind);
    const methods = () => (kind === "external" ? externalMethods() : oauthMethods());
    return (
      <>
        <If when={replaces()}>
          <Each of={replacing()} key={(entry) => entry.key}>{(entry) => {
            const { account, methodID } = untracked(entry);
            return replaceForm(account, methodID);
          }}</Each>
        </If>
        <If when={offersAnother()}>
          <View class="flex-row">
            <Button
              testID={part(props.testID, `${kind}-add`)}
              variant="outline"
              size="xs"
              class="font-normal"
              onPress={() => {
                if (kind === "oauth") replacingAccount.set(null);
                addingKinds.set(new Set(addingKinds()).add(kind));
              }}
            >
              <Icon name="add" class="size-3.5" />
              <Text>{t("settings.providers.accounts.add")}</Text>
            </Button>
          </View>
        </If>
        <If when={!replaces() && !offersAnother()}>
          <If when={kind === "key"}>
            <Each of={[props.integrationId]} key={(id) => id}>{(id) => (
              <ProviderApiKeyForm
                testID={part(props.testID, "key-form")}
                integrationId={id()}
                keyMethod={props.keyMethod}
                connectKey={props.connectKey}
                onSaved={() => {
                  stopAdding(kind);
                  props.onKeySaved();
                }}
              />
            )}</Each>
          </If>
          <If when={kind !== "key"}>
            <Each of={[props.signInIntegrationId]} key={(id) => id}>{(id) => (
              <ProviderOAuthMethods
                testID={part(props.testID, `${kind}-sign-in`)}
                integrationId={id()}
                methods={methods()}
                directory={props.directory}
                integrationClient={props.integrationClient}
                onConnected={() => {
                  stopAdding(kind);
                  return props.onSignedIn();
                }}
                showMethodLabels={methods().length > 1}
              />
            )}</Each>
          </If>
        </If>
      </>
    );
  };

  const nameOf = (kind: CredentialMethod) => {
    if (kind === "key") return t("settings.providers.page.auth.apiKeyLabel");
    return (kind === "oauth" ? oauthMethods() : externalMethods())[0]?.label ?? "";
  };

  const descriptionOf = (kind: CredentialMethod) => {
    if (kind === "key") return t("settings.providers.methods.key.description");
    if (kind === "oauth") return t("settings.providers.methods.oauth.description");
    return t("settings.providers.methods.external.description");
  };

  return (
    <View testID={props.testID} class="gap-3">
      <Each of={kinds()} key={(kind) => kind}>{(item) => {
        const kind = untracked(item);
        const stored = computed(() => props.credentials.filter((credential) => credential.method === kind));
        const status = computed(() => statusOf(kind, stored()));
        return (
          <IntegrationCatalogCard
            testID={part(props.testID, kind)}
            logo={methodIcon(kind)}
            name={nameOf(kind)}
            description={descriptionOf(kind)}
            keepDescriptionWhenNarrow
            status={status().label}
            statusTone={status().tone}
            open={openKinds().has(kind)}
            onOpenChange={(open: boolean) => setOpen(kind, open)}
          >
            <View class="gap-3">
              <If when={props.accounts && stored().length > 0}>
                <ProviderAccounts
                  testID={part(props.testID, `${kind}-accounts`)}
                  connections={stored()}
                  activeId={props.accounts?.activeId ?? null}
                  unusedIds={props.accounts?.unusedIds ?? NO_IDS}
                  busyId={props.accounts?.busyId ?? null}
                  renewingId={props.accounts?.renewingId}
                  replacingId={kind === "oauth" ? replacingAccount()?.account.id ?? null : null}
                  renewStates={props.accounts?.renewStates}
                  canSwitch={props.accounts?.canSwitch ?? false}
                  showActive={props.accounts?.showActive ?? false}
                  onActivate={(account) => props.accounts?.onActivate(account)}
                  onRename={(account, label) => props.accounts?.onRename(account, label)}
                  onRemove={(account) => props.accounts?.onRemove(account)}
                  onRenew={kind === "oauth" && props.canAdd ? props.accounts?.onRenew : undefined}
                  onReauthenticate={
                    kind === "oauth" && props.canAdd && oauthMethods().length > 0
                      ? (account: CredentialConnection, methodID?: string) => {
                          stopAdding("oauth");
                          replacingAccount.set({ account, methodID });
                        }
                      : undefined
                  }
                />
              </If>
              <If when={props.canAdd}>{renderAddForm(kind, () => stored().length > 0)}</If>
            </View>
          </IntegrationCatalogCard>
        );
      }}</Each>
    </View>
  );
}
