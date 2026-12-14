import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { NamespaceSyncState, SyncStatus } from "@/lib/account/storage";
import { KIND_LABEL_KEYS, SYNC_KIND_GROUPS } from "@/lib/account/syncKinds";

import { t, translate } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsCheckboxRow, SettingsGroupTitle } from "./settings-section";
import { SyncItemLists } from "./sync-item-lists";

export type SyncKindActions = {
  onToggle: (namespace: string, enabled: boolean) => void;
  onConfirmDeletes: (namespace: string, token: string) => void;
  onRetire: (namespace: string, retired: boolean) => void;
  onResolve: (namespace: string, key: string, title: string) => void;
};

export type SyncKindsProps = {
  sync: SyncStatus;
  busy: boolean;
  actions: SyncKindActions;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const TWO_COLUMNS_MIN_WIDTH = 576;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const kindStateText = (state: NamespaceSyncState, message: string | null): string | null => {
  switch (state) {
    case "dirty": return t("settings.account.storage.kindState.dirty");
    case "conflict": return t("settings.account.storage.kindState.conflict");
    case "needs-update": return t("settings.account.storage.kindState.needs-update");
    case "needs-confirmation": return t("settings.account.storage.kindState.needs-confirmation");
    case "blocked-by-policy": return t("settings.account.storage.kindState.blocked-by-policy");
    case "retired": return t("settings.account.storage.kindState.retired");
    case "error": return t("settings.account.storage.kindState.error", { message: message ?? "" });
    default: return null;
  }
};

function KindMenu(props: { label: string; disabled: boolean; onRemove: () => void; testID?: string }) {
  return (
    <DropdownMenu
      align="start"
      contentClass="w-fit"
      testID={part(props.testID, "menu")}
      trigger={(
        <Button
          testID={props.testID}
          size="xs"
          variant="ghost"
          class="h-5 w-5 px-0"
          disabled={props.disabled}
          accessibilityLabel={t("settings.account.storage.kind.more", { kind: props.label })}
        >
          <Icon name="more" class="size-3.5" />
        </Button>
      )}
    >
      <DropdownMenuItem testID={part(props.testID, "remove")} variant="destructive" onSelect={props.onRemove}>
        <Text>{t("settings.account.storage.kind.remove")}</Text>
      </DropdownMenuItem>
    </DropdownMenu>
  );
}

export function SyncKinds(props: SyncKindsProps) {
  const width = signal(0);
  const wide = () => width() >= TWO_COLUMNS_MIN_WIDTH;
  const groups = () => {
    const present = new Set(Object.keys(props.sync.kinds));
    return SYNC_KIND_GROUPS
      .map((group) => ({ title: group.title, kinds: group.kinds.filter((kind) => present.has(kind)) }))
      .filter((group) => group.kinds.length > 0);
  };

  const row = (kind: (typeof SYNC_KIND_GROUPS)[number]["kinds"][number]): JSX.Element => {
    const namespaces = props.sync.status?.namespaces ?? {};
    const enabled = props.sync.kinds[kind]?.enabled ?? false;
    const state = namespaces[kind];
    const retired = state?.state === "retired";
    const blocked = state?.state === "blocked-by-policy";
    const label = translate(KIND_LABEL_KEYS[kind]);
    const note = (enabled || retired) && state ? kindStateText(state.state, state.error?.message ?? null) : null;
    const conflicts = enabled && kind === "plans" ? state?.conflicts ?? [] : [];
    const hasLists = enabled && state ? state.deferred.length > 0 || state.skipped.length > 0 : false;
    const pendingDeletes = enabled ? state?.pendingDeletes ?? null : null;
    const id = part(props.testID, kind);
    const footer = retired || conflicts.length > 0 || pendingDeletes || hasLists ? (
      <View class="gap-1">
        {retired ? (
          <View class="flex-row">
            <Button testID={part(id, "bring-back")} size="xs" variant="outline" disabled={props.busy} onPress={() => props.actions.onRetire(kind, false)}>
              <Text>{t("settings.account.storage.kind.bringBack")}</Text>
            </Button>
          </View>
        ) : null}
        {pendingDeletes ? (
          <View class="flex-row">
            <Button testID={part(id, "confirm-deletes")} size="xs" variant="outline" disabled={props.busy} onPress={() => props.actions.onConfirmDeletes(kind, pendingDeletes.token)}>
              <Text>{t("settings.account.storage.kindState.confirmDeletes", { count: pendingDeletes.keys.length })}</Text>
            </Button>
          </View>
        ) : null}
        {conflicts.map((conflict) => (
          <View testID={part(id, `conflict-${conflict.key}`)} class="min-w-0 flex-row items-center gap-2">
            <View class="min-w-0 shrink" tooltip={conflict.title}>
              <Text class={`truncate text-foreground ${META}`}>{conflict.title}</Text>
            </View>
            <Button testID={part(id, `resolve-${conflict.key}`)} size="xs" variant="outline" disabled={props.busy} onPress={() => props.actions.onResolve(kind, conflict.key, conflict.title)}>
              <Text>{t("settings.account.storage.conflict.open")}</Text>
            </Button>
          </View>
        ))}
        {hasLists && state ? <SyncItemLists deferred={state.deferred} skipped={state.skipped} /> : null}
      </View>
    ) : undefined;
    return (
      <SettingsCheckboxRow
        testID={id}
        checked={enabled && !retired}
        disabled={props.busy || blocked || retired}
        onChange={(value: boolean) => props.actions.onToggle(kind, value)}
        label={label}
        ariaLabel={label}
        labelAccessory={!retired && !blocked ? (
          <KindMenu testID={part(id, "more")} label={label} disabled={props.busy} onRemove={() => props.actions.onRetire(kind, true)} />
        ) : undefined}
        description={note}
        footer={footer}
      />
    );
  };

  const grid = (kinds: readonly (typeof SYNC_KIND_GROUPS)[number]["kinds"][number][]) => {
    if (!wide()) return <View class="gap-y-1">{kinds.map(row)}</View>;
    const pairs: (typeof kinds)[number][][] = [];
    kinds.forEach((kind, index) => {
      if (index % 2 === 0) pairs.push([]);
      pairs[pairs.length - 1]?.push(kind);
    });
    return (
      <View class="gap-y-1">
        {pairs.map((pair) => (
          <View class="flex-row gap-x-6">
            {pair.map((kind) => <View class="min-w-0 flex-1 basis-0">{row(kind)}</View>)}
            {pair.length === 1 ? <View class="min-w-0 flex-1 basis-0" /> : null}
          </View>
        ))}
      </View>
    );
  };

  return (
    <View testID={props.testID} class="gap-3" onLayout={({ bounds }) => width.set(bounds.size.width)}>
      <View class="flex-row items-center gap-1.5">
        <SettingsGroupTitle>{t("settings.account.storage.kinds.title")}</SettingsGroupTitle>
        <SettingsInfoHint>{t("settings.account.storage.kinds.info")}</SettingsInfoHint>
      </View>
      {() =>
        groups().map((group) => (
          <View testID={part(props.testID, `group-${group.title}`)} class="gap-1">
            <Text class={`text-muted-foreground ${META}`}>{translate(group.title)}</Text>
            {grid(group.kinds)}
          </View>
        ))
      }
    </View>
  );
}
