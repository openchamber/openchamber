import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlAuthAccount } from "@/lib/source-control/types";

import { cx } from "./class-names";
import { ProviderIcon } from "./provider-icon";

type SourceControlAccountGroup = {
  key: string;
  accounts: SourceControlAuthAccount[];
};

const groupSourceControlAccounts = (accounts: SourceControlAuthAccount[]): SourceControlAccountGroup[] => {
  const groups = new Map<string, SourceControlAccountGroup>();
  for (const account of accounts) {
    const key = JSON.stringify([account.user.provider, account.user.instance, account.user.id]);
    const group = groups.get(key);
    if (group) group.accounts.push(account);
    else groups.set(key, { key, accounts: [account] });
  }
  return Array.from(groups.values());
};

const credentialHandle = (id: string): string | null => /[0-9a-f]{8}(?=-[0-9a-f]{4}-)/i.exec(id)?.[0] ?? null;

export type SourceControlAccountListProps = {
  accounts: SourceControlAuthAccount[];
  avatarAlt: (username: string) => string;
  sourceLabel: (account: SourceControlAuthAccount) => string;
  statusLabel: (account: SourceControlAuthAccount) => string | null;
  currentLabel: string;
  renderActions: (account: SourceControlAuthAccount) => JSX.Element;
  providerDescriptor?: (provider: string) => SourceControlProviderDescriptor;
  testID?: string;
};

export function SourceControlAccountList(props: SourceControlAccountListProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const descriptorOf = (provider: string) => props.providerDescriptor?.(provider) ?? unknownProviderDescriptor(provider);
  return () => {
    const groups = groupSourceControlAccounts(props.accounts);
    return (
      <View testID={props.testID}>
        {groups.map((group, groupIndex) => {
          const user = group.accounts[0].user;
          const groupID = `group-${groupIndex}`;
          return (
            <View
              testID={id(groupID)}
              class={cx("py-3 first:pt-0 last:pb-0", groupIndex < groups.length - 1 && "border-b border-surface-subtle")}
            >
              <View class="min-w-0 flex-row items-center gap-3">
                {user.avatarUrl ? (
                  <Image
                    testID={id(`${groupID}-avatar`)}
                    src={user.avatarUrl}
                    accessibilityLabel={props.avatarAlt(user.username)}
                    class="size-9 shrink-0 rounded-full bg-tile-inset object-cover"
                  />
                ) : (
                  <View testID={id(`${groupID}-avatar`)} class="size-9 shrink-0 items-center justify-center rounded-full bg-tile-inset">
                    <ProviderIcon descriptor={descriptorOf(user.provider)} variant="fill" className="size-4 text-muted-foreground" />
                  </View>
                )}
                <View class="min-w-0">
                  <Text testID={id(`${groupID}-name`)} class="truncate whitespace-nowrap text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
                    {user.name?.trim() || user.username}
                  </Text>
                  <Text testID={id(`${groupID}-username`)} class="truncate whitespace-nowrap font-mono text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                    {user.username}
                  </Text>
                </View>
              </View>
              <View class="ms-12 mt-2">
                {group.accounts.map((account, accountIndex) => {
                  const source = props.sourceLabel(account);
                  const status = props.statusLabel(account);
                  const handle = group.accounts.some((other) => other !== account && props.sourceLabel(other) === source)
                    ? credentialHandle(account.id)
                    : null;
                  const rowID = `${groupID}-account-${accountIndex}`;
                  return (
                    <View
                      testID={id(rowID)}
                      class={cx(
                        "flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2 first:pt-0 last:pb-0",
                        accountIndex < group.accounts.length - 1 && "border-b border-surface-subtle",
                      )}
                    >
                      <View class="min-w-0 shrink flex-row flex-wrap items-center gap-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
                        <Text testID={id(`${rowID}-source`)}>{source}</Text>
                        {status ? (
                          <>
                            <Text accessibilityElementsHidden>·</Text>
                            <Text testID={id(`${rowID}-status`)} class="text-status-warning">{status}</Text>
                          </>
                        ) : null}
                        {handle ? (
                          <>
                            <Text accessibilityElementsHidden>·</Text>
                            <Text testID={id(`${rowID}-handle`)} class="font-mono">{handle}</Text>
                          </>
                        ) : null}
                        {group.accounts.length > 1 && account.current ? (
                          <View testID={id(`${rowID}-current`)} class="rounded-full bg-tile-inset px-1.5">
                            <Text>{props.currentLabel}</Text>
                          </View>
                        ) : null}
                      </View>
                      <View class="ms-auto min-w-0 max-w-full shrink flex-row flex-wrap justify-end gap-2">{props.renderActions(account)}</View>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })}
      </View>
    );
  };
}
