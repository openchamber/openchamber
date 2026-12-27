import { cleanup, keymap, signal, Text, untracked, View } from "nsh";

import { connectionNeedsAuth } from "@/components/sections/providers/providerAuth";
import type { AccountRenewState, CredentialConnection } from "@/components/sections/providers/providerAuth";
import { ascendingIdCreatedAt } from "@/lib/opencode/ids";
import type { IntegrationConnection as ConnectionInfo } from "@/lib/opencode/model";

import { openUrl } from "../host/open-url";
import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { textDirection } from "./composer-context-model";
import { ContextMenu, ContextMenuItem } from "./context-menu";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { Input } from "./input/input";
import { SETTINGS_ICON_BUTTON_CLASS } from "./settings-section";

export type ProviderAccountsProps = {
  connections: readonly ConnectionInfo[];
  activeId: string | null;
  unusedIds: ReadonlySet<string>;
  busyId: string | null;
  renewingId?: string | null;
  replacingId?: string | null;
  renewStates?: Readonly<Record<string, AccountRenewState>>;
  canSwitch: boolean;
  showActive: boolean;
  onActivate: (account: CredentialConnection) => void;
  onRename: (account: CredentialConnection, label: string) => void;
  onRemove: (account: CredentialConnection) => void;
  onRenew?: (account: CredentialConnection) => void;
  onReauthenticate?: (account: CredentialConnection, methodID?: string) => void;
  connectionNeedsAuth?: (connection: ConnectionInfo) => boolean;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

const METHOD_LABEL_KEYS = {
  key: {
    plain: "settings.providers.accounts.method.key",
    unused: "settings.providers.accounts.method.keyUnused",
    added: "settings.providers.accounts.method.keyAdded",
  },
  oauth: {
    plain: "settings.providers.accounts.method.oauth",
    unused: "settings.providers.accounts.method.oauthUnused",
    added: "settings.providers.accounts.method.oauthAdded",
  },
  external: {
    plain: "settings.providers.accounts.method.external",
    unused: "settings.providers.accounts.method.externalUnused",
    added: "settings.providers.accounts.method.externalAdded",
  },
} as const satisfies Record<CredentialConnection["method"], Record<"plain" | "unused" | "added", string>>;

const SUBTITLE = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const formatAddedDate = (credentialId: string): string | null => {
  const addedAt = ascendingIdCreatedAt(credentialId);
  return addedAt === null ? null : new DateTimeFormat(currentIntlLocale(), { dateStyle: "medium" }).format(addedAt);
};

function AccountTile(props: { icon: IconName }) {
  return (
    <View class="size-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-muted-foreground">
      <Icon name={props.icon} class="size-4" />
    </View>
  );
}

function AccountSubtitle(props: {
  connection: ConnectionInfo;
  fallback: string;
  renewState?: AccountRenewState;
  needsAuth: boolean;
  testID?: string;
}) {
  const view = () => {
    const { connection, renewState, needsAuth } = props;
    if (needsAuth && connection.status && renewState?.status === "renewed") {
      return { tone: "text-status-warning", text: connection.status.message, wrap: true };
    }
    if (renewState) {
      if (renewState.status === "renewed") return { tone: "text-status-success", text: t("settings.providers.accounts.renew.renewed"), wrap: true };
      if (renewState.status === "needs_signin") return { tone: "text-status-warning", text: t("settings.providers.accounts.renew.needsSignIn"), wrap: true };
      if (renewState.status === "unsupported") return { tone: "text-muted-foreground", text: t("settings.providers.accounts.renew.unsupported"), wrap: true };
      return { tone: "text-status-error", text: t("settings.providers.accounts.renew.failed"), wrap: true };
    }
    return needsAuth && connection.status
      ? { tone: "text-status-warning", text: connection.status.message, wrap: true }
      : { tone: "text-muted-foreground", text: props.fallback, wrap: false };
  };
  return (
    <Text testID={props.testID} class={`${SUBTITLE} ${view().tone} ${view().wrap ? "break-words" : ""}`}>
      {view().text}
    </Text>
  );
}

function SignInAgainButton(props: { url: string | undefined; account: string; open: (url: string) => void; testID?: string }) {
  return props.url ? (
    <Button
      testID={props.testID}
      variant="outline"
      size="xs"
      onPress={() => {
        if (props.url) props.open(props.url);
      }}
      accessibilityLabel={t("settings.providers.accounts.signInAria", { account: props.account })}
      label={t("settings.providers.accounts.signIn")}
    />
  ) : null;
}

function RenameField(props: { initial: string; onSave: (label: string) => void; onCancel: () => void; testID?: string }) {
  const value = signal(props.initial);
  const save = () => {
    const trimmed = value().trim();
    if (trimmed.length === 0 || trimmed === props.initial) {
      props.onCancel();
      return;
    }
    props.onSave(trimmed);
  };
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);
  return (
    <View
      testID={props.testID}
      class="min-w-0 flex-1 flex-row items-center gap-2"
      onFocusIn={() => {
        release();
        unbind = keymap.bind("escape", () => props.onCancel(), { forFocus: true, when: "always", overFocused: true });
      }}
      onFocusOut={release}
    >
      <Input
        testID={sub(props.testID, "input")}
        autoFocus
        value={value()}
        onChange={(next) => value.set(next)}
        onSubmit={save}
        label={t("settings.providers.accounts.nameAria")}
        class="h-8 max-w-[18rem]"
      />
      <Button testID={sub(props.testID, "save")} size="xs" onPress={save} label={t("settings.providers.accounts.save")} />
      <Button testID={sub(props.testID, "cancel")} variant="ghost" size="xs" onPress={() => props.onCancel()} label={t("settings.providers.page.actions.cancel")} />
    </View>
  );
}

function Spinner() {
  return <Icon name="loader-4" class="size-3.5 animate-spin" />;
}

export function ProviderAccounts(props: ProviderAccountsProps) {
  const renamingId = signal<string | null>(null);
  const needsAuth = (connection: ConnectionInfo) => (props.connectionNeedsAuth ?? connectionNeedsAuth)(connection);
  const open = (url: string) => (props.openExternalUrl ?? openUrl)(url);
  const signInUrl = (connection: ConnectionInfo) => (needsAuth(connection) ? connection.status?.url : undefined);
  const repeatedLabels = () => {
    const labels = props.connections.flatMap((connection) => (connection.type === "credential" ? [connection.label] : []));
    return new Set(labels.filter((label, index) => labels.indexOf(label) !== index));
  };
  const rowClass = (last: boolean, extra = "") => cx("min-w-0 flex-row items-center gap-3 py-2.5", !last && "border-b border-surface-subtle", extra);

  return (
    <View testID={props.testID}>
      <Each of={props.connections} key={(connection) => (connection.type === "env" ? `env-${connection.name}` : connection.id)}>{(item, index) => {
        const first = untracked(item);
        if (first.type === "env") {
          const connection = item;
          const rowID = sub(props.testID, `env-${first.name}`);
          return (
            <View testID={rowID} class={rowClass(index() === props.connections.length - 1)}>
              <AccountTile icon="terminal-box" />
              <View class="min-w-0 flex-1">
                <Text class="truncate font-mono text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{first.name}</Text>
                <AccountSubtitle
                  testID={sub(rowID, "subtitle")}
                  connection={connection()}
                  needsAuth={needsAuth(connection())}
                  fallback={t("settings.providers.accounts.environment")}
                />
              </View>
              <SignInAgainButton testID={sub(rowID, "sign-in")} url={signInUrl(connection())} account={first.name} open={open} />
            </View>
          );
        }

        const connection = (): CredentialConnection => {
          const current = item();
          return current.type === "credential" ? current : first;
        };
        const rowID = sub(props.testID, first.id);
        const renewingId = () => props.renewingId ?? null;
        const replacingId = () => props.replacingId ?? null;
        const active = () => first.id === props.activeId;
        const unused = () => props.unusedIds.has(first.id);
        const busy = () => props.busyId !== null || renewingId() !== null || replacingId() !== null;
        const renewState = () => props.renewStates?.[first.id];
        const hasExternalSignInUrl = () => Boolean(needsAuth(connection()) && connection().status?.url);
        const showInPlaceSignIn = () => connection().method === "oauth"
          && !hasExternalSignInUrl()
          && replacingId() !== first.id
          && Boolean(props.onReauthenticate)
          && (renewState()?.status === "needs_signin" || renewState()?.status === "unsupported");
        const showCheckRenew = () => connection().method === "oauth"
          && !hasExternalSignInUrl()
          && replacingId() !== first.id
          && !showInPlaceSignIn()
          && Boolean(props.onRenew);
        const labelKeys = () => METHOD_LABEL_KEYS[connection().method];
        const methodLabel = () => {
          if (unused()) return t(labelKeys().unused);
          const added = repeatedLabels().has(connection().label) ? formatAddedDate(first.id) : null;
          return added ? t(labelKeys().added, { date: added }) : t(labelKeys().plain);
        };
        const methodIcon = (): IconName => connection().method === "oauth" ? "user-3" : connection().method === "external" ? "terminal-box" : "key";
        const renaming = () => renamingId() === first.id;
        const methodID = () => {
          const state = renewState();
          return state && (state.status === "needs_signin" || state.status === "unsupported") ? state.methodID : undefined;
        };

        return (
          <ContextMenu
            disabled={busy() || renaming()}
            triggerTestID={rowID}
            triggerClass={rowClass(index() === props.connections.length - 1, unused() ? "opacity-60" : "")}
            trigger={
              <>
                <AccountTile icon={methodIcon()} />
                <If when={renaming()}>
                  <RenameField
                    testID={sub(rowID, "rename")}
                    initial={connection().label}
                    onCancel={() => renamingId.set(null)}
                    onSave={(label) => {
                      renamingId.set(null);
                      props.onRename(connection(), label);
                    }}
                  />
                </If>
                <If when={!(renaming())}>
                  <>
                    <View class="min-w-0 flex-1">
                      <View class="min-w-0 flex-row items-center gap-2">
                        <Text class="truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground" style={{ direction: textDirection(connection().label) }}>{connection().label}</Text>
                        <If when={props.showActive && active()}>
                          <View testID={sub(rowID, "active")} class="shrink-0 rounded-full bg-interactive-selection px-2 py-px">
                            <Text class="text-[0.625rem] leading-[15px] font-medium text-interactive-selection-foreground">
                              {t("settings.providers.accounts.active")}
                            </Text>
                          </View>
                        </If>
                      </View>
                      <AccountSubtitle
                        testID={sub(rowID, "subtitle")}
                        connection={connection()}
                        needsAuth={needsAuth(connection())}
                        fallback={methodLabel()}
                        renewState={renewState()}
                      />
                    </View>
                    <SignInAgainButton testID={sub(rowID, "sign-in")} url={signInUrl(connection())} account={connection().label} open={open} />
                    <If when={showInPlaceSignIn() && props.onReauthenticate}>
                      <Button
                        testID={sub(rowID, "sign-in-again")}
                        variant="outline"
                        size="xs"
                        disabled={busy()}
                        class="font-normal shrink-0"
                        onPress={() => props.onReauthenticate?.(connection(), methodID())}
                        accessibilityLabel={t("settings.providers.accounts.signInAria", { account: connection().label })}
                        label={t("settings.providers.accounts.signInAgain")}
                      />
                    </If>
                    <If when={showCheckRenew() && props.onRenew}>
                      <Button
                        testID={sub(rowID, "check-renew")}
                        variant="outline"
                        size="xs"
                        disabled={busy()}
                        class="font-normal shrink-0"
                        onPress={() => props.onRenew?.(connection())}
                        accessibilityLabel={t("settings.providers.accounts.checkRenewAria", { account: connection().label })}
                      >
                        <If when={renewingId() === first.id}><Spinner /></If>
                        <Text>{t("settings.providers.accounts.checkRenew")}</Text>
                      </Button>
                    </If>
                    <If when={props.canSwitch && !active() && !unused()}>
                      <Button
                        testID={sub(rowID, "use")}
                        variant="outline"
                        size="xs"
                        disabled={busy()}
                        class="font-normal shrink-0"
                        onPress={() => props.onActivate(connection())}
                        accessibilityLabel={t("settings.providers.accounts.useAria", { account: connection().label })}
                      >
                        <If when={props.busyId === first.id}><Spinner /></If>
                        <Text>{t("settings.providers.accounts.use")}</Text>
                      </Button>
                    </If>
                    <DropdownMenu
                      testID={sub(rowID, "menu")}
                      align="end"
                      trigger={
                        <Button
                          testID={sub(rowID, "menu-trigger")}
                          variant="ghost"
                          size="icon"
                          disabled={busy()}
                          class={cx(SETTINGS_ICON_BUTTON_CLASS, "shrink-0")}
                          accessibilityLabel={t("settings.providers.accounts.menuAria", { account: connection().label })}
                        >
                          <Icon name="more" class="size-4" />
                        </Button>
                      }
                    >
                      <DropdownMenuItem
                        testID={sub(rowID, "menu-rename")}
                        icon="pencil"
                        label={t("settings.providers.accounts.rename")}
                        onSelect={() => renamingId.set(first.id)}
                      />
                      <DropdownMenuItem
                        testID={sub(rowID, "menu-remove")}
                        icon="delete-bin"
                        variant="destructive"
                        label={t("settings.providers.accounts.remove")}
                        onSelect={() => props.onRemove(connection())}
                      />
                    </DropdownMenu>
                  </>
                </If>
              </>
            }
          >
            <ContextMenuItem
              testID={sub(rowID, "context-rename")}
              icon="pencil"
              label={t("settings.providers.accounts.rename")}
              onSelect={() => renamingId.set(first.id)}
            />
            <ContextMenuItem
              testID={sub(rowID, "context-remove")}
              icon="delete-bin"
              variant="destructive"
              label={t("settings.providers.accounts.remove")}
              onSelect={() => props.onRemove(connection())}
            />
          </ContextMenu>
        );
      }}</Each>
    </View>
  );
}
