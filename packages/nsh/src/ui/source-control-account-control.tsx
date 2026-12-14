import { Image, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { SourceControlAuthStatus, SourceControlIdentity } from "@/lib/api/types";
import { getManagedCredentialSourceLabelKey } from "@/lib/source-control/identity";
import { unknownProviderDescriptor, type SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { ProviderIcon } from "./provider-icon";
import { rowTooltip } from "./row-tooltip";

const SEPARATOR = "·";

const AVATAR_CLASS = "h-6 w-6 items-center justify-center overflow-hidden rounded-full border border-edge bg-muted/80";

export type SourceControlAccountControlProps = {
  className?: string;
  identity: SourceControlIdentity;
  directory?: string;
  status?: SourceControlAuthStatus | null;
  descriptor?: SourceControlProviderDescriptor;
  onSwitchAccount?: (accountId: string) => Promise<void>;
  testID?: string;
};

export function SourceControlAccountControl(props: SourceControlAccountControlProps) {
  const switching = signal(false);
  const descriptor = () => props.descriptor ?? unknownProviderDescriptor(props.identity.provider);
  const provider = () => descriptor().label;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  const switchAccount = async (accountId: string) => {
    if (!accountId || switching()) return;
    switching.set(true);
    try {
      await props.onSwitchAccount?.(accountId);
    } catch {
      switching.set(false);
      return;
    }
    switching.set(false);
  };

  return () => {
    const status = props.status ?? null;
    if (status?.status !== "connected") return null;
    const login = status.user.username || null;
    const avatarUrl = status.user.avatarUrl ?? null;
    const accounts = status.accounts;
    const title = login
      ? t("header.sourceControl.connectedWithLogin", { login, provider: provider() })
      : t("header.sourceControl.connected", { provider: provider() });
    const avatar = (): JSX.Element =>
      avatarUrl ? (
        <Image
          testID={part("avatar")}
          src={avatarUrl}
          role="image"
          accessibilityLabel={login ? t("header.sourceControl.avatarWithLogin", { login }) : t("header.sourceControl.avatar", { provider: provider() })}
          class="h-full w-full object-cover"
        />
      ) : (
        <ProviderIcon descriptor={descriptor()} variant="fill" className="h-3.5 w-3.5 text-foreground" />
      );

    if (accounts.length <= 1) {
      return (
        <View testID={props.testID} class={cx(AVATAR_CLASS, props.className)} tooltip={rowTooltip(title)}>
          {avatar()}
        </View>
      );
    }

    return (
      <DropdownMenu
        testID={part("menu")}
        align="end"
        contentClass="w-64"
        trigger={
          <View
            testID={props.testID}
            role="button"
            accessibilityLabel={title}
            class={cx(AVATAR_CLASS, "p-0 hover:ring-2 hover:ring-primary/40 disabled:opacity-50", props.className)}
            disabled={switching()}
            tooltip={rowTooltip(title)}
          >
            {avatar()}
          </View>
        }
      >
        <DropdownMenuLabel testID={part("accounts-title")} label={t("header.sourceControl.accountsTitle", { provider: provider() })} />
        <DropdownMenuSeparator />
        {accounts.map((account) => {
          const user = account.user;
          const current = Boolean(account.current);
          const sourceLabel = t(getManagedCredentialSourceLabelKey(account.source ?? "oauth"));
          return (
            <DropdownMenuItem
              testID={part(`account-${account.id}`)}
              class="gap-2"
              disabled={switching()}
              onSelect={() => {
                if (!current) void switchAccount(account.id);
              }}
            >
              {user?.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  role="image"
                  accessibilityLabel={user.username ? t("header.sourceControl.avatarWithLogin", { login: user.username }) : t("header.sourceControl.avatar", { provider: provider() })}
                  class="h-6 w-6 rounded-full border border-edge bg-muted object-cover"
                />
              ) : (
                <View class="h-6 w-6 items-center justify-center rounded-full border border-edge bg-muted">
                  <ProviderIcon descriptor={descriptor()} variant="fill" className="h-3 w-3 text-muted-foreground" />
                </View>
              )}
              <View class="min-w-0 flex-1 flex-col">
                <Text class="truncate whitespace-nowrap text-[13.5px] leading-[20px] text-foreground">
                  {user?.name?.trim() || user.username || descriptor().label}
                </Text>
                {user.username ? (
                  <Text class="truncate whitespace-nowrap text-[12px] leading-[17px] text-muted-foreground">
                    <Text class="font-mono">{user.username}</Text>
                    <Text class="mx-1 opacity-50">{SEPARATOR}</Text>
                    <Text>{sourceLabel}</Text>
                  </Text>
                ) : null}
              </View>
              {current ? <Icon name="check" class="h-4 w-4 text-primary" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenu>
    );
  };
}
