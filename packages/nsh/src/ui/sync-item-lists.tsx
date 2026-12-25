import { computed, Text, View } from "nsh";
import type { SyncSnapshot } from "@/lib/account/storage";

import { t } from "../lib/i18n";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";

type NamespaceSnapshot = SyncSnapshot["namespaces"][string];

export type SyncItemListsProps = {
  deferred: NamespaceSnapshot["deferred"];
  skipped: NamespaceSnapshot["skipped"];
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  testID?: string;
};

const deferredReason = (reason: string): string | null => {
  const text = reason.toLowerCase();
  if (text === 'lazy') return null;
  if (text.includes('machine-bound')) return t('settings.account.storage.items.deferred.machineBound');
  if (text.includes('secret') || text.includes('credential')) return t('settings.account.storage.items.deferred.secrets');
  if (text.includes('project') || text.includes('personal storage') || text.includes('store holding')) return t('settings.account.storage.items.deferred.project');
  return t('settings.account.storage.items.deferred.other');
};

const skippedReason = (reason: string): string => {
  if (reason === 'too-large') return t('settings.account.storage.items.skipped.tooLarge');
  if (reason === 'quota') return t('settings.account.storage.items.skipped.quota');
  return t('settings.account.storage.items.skipped.machineBound');
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

export function SyncItemLists(props: SyncItemListsProps) {
  const waiting = computed(() => props.deferred.flatMap((item) => {
    const reason = deferredReason(item.reason);
    return reason ? [{ ...item, reason }] : [];
  }));
  const left = computed(() => props.skipped.map((item) => ({ ...item, reason: skippedReason(item.reason) })));
  const summary = () => [
    waiting().length > 0 ? t("settings.account.storage.items.waiting", { count: waiting().length }) : null,
    left().length > 0 ? t("settings.account.storage.items.skipped", { count: left().length }) : null,
  ].filter(Boolean).join(" · ");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <If when={waiting().length > 0 || left().length > 0}>
      <Collapsible testID={props.testID} defaultOpen={props.defaultOpen} onOpenChange={props.onOpenChange}>
        <CollapsibleTrigger
          testID={id("trigger")}
          class={`w-fit max-w-full self-start gap-1 px-0 py-0 ${META} text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:ring-0 focus-visible:bg-interactive-hover`}
          label={summary()}
          accessibilityLabel={summary()}
        />
        <CollapsibleContent>
          <View testID={id("list")} role="list" class="mt-1 gap-0.5">
            <Each of={[...waiting(), ...left()]} key="index">
              {(item, index) => (
                <Text
                  testID={id(`row-${index()}`)}
                  class={`${META} text-start text-foreground`}
                  tooltip={item().key ? <Text class={`${META} rounded-md bg-popover px-2 py-1 text-popover-foreground`}>{item().key}</Text> : undefined}
                >
                  {item().title || item().key}<Text class="text-muted-foreground">{` · ${item().reason}`}</Text>
                </Text>
              )}
            </Each>
          </View>
        </CollapsibleContent>
      </Collapsible>
    </If>
  );
}
