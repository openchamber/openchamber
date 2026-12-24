import { effect, inputModality, keymap, platform, signal, Text, untracked, View, windowSize } from "nsh";

import type { GitRemote } from "@/lib/api/types";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { longPressTooltip } from "./row-tooltip";
import { Spinner } from "./spinner";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

type SyncAction = "fetch" | "pull" | "sync" | "publish" | null;

export type SyncActionsProps = {
  syncAction: SyncAction;
  remotes: GitRemote[];
  onFetch: (remote: GitRemote) => void;
  onPull: (remote: GitRemote) => void;
  onSync: (remote: GitRemote) => void;
  onPublish: () => void;
  onChooseSyncTargets: () => void;
  currentBranch?: string;
  hasTracking?: boolean;
  onRemoveRemote?: (remote: GitRemote) => void;
  disabled: boolean;
  removingRemoteName?: string | null;
  iconOnly?: boolean;
  aheadCount?: number;
  behindCount?: number;
  trackingRemoteName?: string;
  trackingBranch?: string | null;
  hasUncommittedChanges?: boolean;
  choosesPushDestination?: boolean;
  density?: "full" | "compact" | "tight";
  defaultMenuOpen?: boolean;
  testID?: string;
};

const CONTROL_STATE = "hover:bg-interactive-hover focus-visible:bg-interactive-hover disabled:opacity-50 disabled:hover:bg-transparent transition-colors";
const MENU_ICON = "size-4 text-muted-foreground";
const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
const COUNT = new NumberFormat("en", { useGrouping: false });
const ignorePress = () => undefined;

export function SyncActions(props: SyncActionsProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const remotes = () => props.remotes ?? [];
  const trackingRemote = () => props.trackingRemoteName
    ? remotes().find((remote) => remote.name === props.trackingRemoteName)
    : undefined;
  const busy = () => props.syncAction !== null || Boolean(props.removingRemoteName);
  const spinning = () => props.syncAction === "sync" || props.syncAction === "publish";
  const blockedRebase = () => (props.behindCount ?? 0) > 0 && props.hasUncommittedChanges === true;
  const detached = () => !props.currentBranch || props.currentBranch === "HEAD";
  const primaryDisabled = () => props.disabled || busy() || detached() || (props.hasTracking === true && blockedRebase());
  const moreDisabled = () => props.disabled || busy() || remotes().length === 0;
  const pushDisabled = () => detached() || (props.hasTracking === true && (props.aheadCount ?? 0) === 0);
  const pullDisabled = () => !trackingRemote() || props.hasUncommittedChanges === true;
  const reasonFocusable = () => blockedRebase() || detached();
  const publishLabel = () => t(props.choosesPushDestination ? "gitView.publish.pushTo" : "gitView.publish.title");
  const primaryLabel = () => props.hasTracking ? t("gitView.sync.syncChanges") : publishLabel();
  const moreKeyboardFocused = signal(false);
  const moreLabel = () => t("gitView.sync.moreActionsAria");

  const counts = () => {
    if (detached()) return "";
    const behind = props.behindCount ?? 0;
    const ahead = props.aheadCount ?? 0;
    return [
      behind > 0 ? `↓${COUNT.format(behind)}` : "",
      ahead > 0 ? `↑${COUNT.format(ahead)}` : "",
    ].filter(Boolean).join(" ");
  };
  const primaryText = () => {
    if (props.density === "tight") return "";
    const word = props.density === "compact" ? "" : props.hasTracking ? t("gitView.sync.sync") : publishLabel();
    return [word, counts()].filter(Boolean).join(" ");
  };

  const hint = () => {
    if (detached()) return t("gitView.publish.detached");
    if (!props.hasTracking) return publishLabel();
    if (blockedRebase()) return t("gitView.sync.commitOrStashTooltip");
    if (!trackingRemote()) return t("gitView.sync.noRemoteTooltip");
    const ahead = props.aheadCount ?? 0;
    const behind = props.behindCount ?? 0;
    return ahead > 0 || behind > 0
      ? t("gitView.sync.syncChangesTooltip", { ahead, behind })
      : t("gitView.sync.syncChanges");
  };

  const activatePrimary = () => {
    if (primaryDisabled()) return;
    if (!props.hasTracking) {
      props.onPublish();
      return;
    }
    const remote = trackingRemote();
    if (remote) props.onSync(remote);
    else props.onChooseSyncTargets();
  };

  const primaryTouchHint = longPressTooltip();
  const moreTouchHint = longPressTooltip();
  const reasonFocused = signal(false);
  effect(() => {
    if (reasonFocused()) return keymap.bind({ escape: () => reasonFocused.set(false) }, { forFocus: true });
  });

  return (
    <View testID={props.testID} class="self-start flex-row items-center overflow-hidden rounded-[7px] border border-oc-edge bg-surface-elevated antialiased">
      <View
        focusable={reasonFocusable()}
        accessibilityDescription={reasonFocusable() ? hint() : undefined}
        onFocus={() => reasonFocused.set(reasonFocusable())}
        onBlur={() => reasonFocused.set(false)}
        onLongPress={TOUCH ? primaryTouchHint.onLongPress : undefined}
        delayLongPress={600}
        tooltip={
          <TooltipContent testID={id("primary-tooltip")} sideOffset={8} open={reasonFocused() ? true : primaryTouchHint.open()}>
            <Text>{hint()}</Text>
          </TooltipContent>
        }
      >
        <View
          testID={id("primary")}
          role="button"
          disabled={primaryDisabled()}
          onPress={activatePrimary}
          accessibilityLabel={primaryLabel()}
          class={`h-7 flex-row items-center gap-1.5 px-2 text-[13.5px] leading-[20px] font-medium text-foreground max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:min-w-9 max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] ${CONTROL_STATE}`}
        >
          {spinning() ? <Spinner testID={id("spinner")} /> : <Icon name="refresh" />}
          {primaryText() ? (
            <Text testID={id("label")} class={`whitespace-nowrap ${counts() ? "tabular-nums" : ""}`}>{primaryText()}</Text>
          ) : null}
        </View>
      </View>

      <DropdownMenu
        align="end"
        defaultOpen={props.defaultMenuOpen}
        contentClass={`w-[${Math.min(360, Math.max(128, windowSize().width - 32))}px] max-h-[320px]`}
        trigger={
          <View
            testID={id("more")}
            role="button"
            disabled={moreDisabled()}
            accessibilityLabel={moreLabel()}
            onFocus={() => moreKeyboardFocused.set(inputModality() === "keyboard")}
            onBlur={() => moreKeyboardFocused.set(false)}
            onLongPress={TOUCH ? moreTouchHint.onLongPress : undefined}
            delayLongPress={600}
            tooltip={
              <TooltipContent delay={100} testID={id("more-tooltip")} side="bottom" sideOffset={6} open={TOUCH ? moreTouchHint.open() : moreKeyboardFocused() || undefined}>
                <Text>{moreLabel()}</Text>
              </TooltipContent>
            }
            class={`h-7 w-6 items-center justify-center border-s border-interactive-border text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground max-[1025px]:pointer-coarse:h-9 max-[1025px]:pointer-coarse:w-9 max-[1025px]:pointer-coarse:min-w-9 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${CONTROL_STATE}`}
          >
            <Icon name="arrow-down-s" />
          </View>
        }
      >
        <DropdownMenuItem testID={id("push")} disabled={pushDisabled()} onSelect={() => props.onPublish()}>
          <Icon name="arrow-up" class={MENU_ICON} />
          <Text>{props.hasTracking ? t("gitView.sync.push") : publishLabel()}</Text>
        </DropdownMenuItem>
        <DropdownMenuItem
          testID={id("pull")}
          disabled={pullDisabled()}
          onSelect={() => {
            const remote = trackingRemote();
            if (remote) props.onPull(remote);
          }}
        >
          <Icon name="arrow-down" class={MENU_ICON} />
          <Text>{t("gitView.sync.pullRebase")}</Text>
        </DropdownMenuItem>
        <DropdownMenuSeparator testID={id("separator")} />
        <Each of={remotes()} key={(remote) => remote.name}>{(current) => {
          const { name } = untracked(current);
          return (
            <DropdownMenuItem testID={id(`fetch-${name}`)} onSelect={() => props.onFetch(current())}>
              <View class="w-full flex-row items-center gap-2">
                <Icon name="download" class={MENU_ICON} />
                <View class="min-w-0 flex-1">
                  <Text testID={id(`fetch-label-${name}`)} class="text-[13.5px] leading-[20px] text-foreground">
                    {t("gitView.sync.fetchFromRemote", { name })}
                  </Text>
                  <Text testID={id(`fetch-url-${name}`)} class="truncate text-[12.5px] leading-[18px] text-muted-foreground">
                    {current().fetchUrl}
                  </Text>
                </View>
                {props.onRemoveRemote && name !== props.trackingRemoteName ? (
                  <Tooltip
                    testID={id(`remove-tooltip-${name}`)}
                    sideOffset={8}
                    content={<Text>{t("gitView.header.removeRemoteTitle", { name })}</Text>}
                  >
                    <TooltipPressable focusable={false} onPress={busy() ? ignorePress : undefined}>
                      <Button
                        testID={id(`remove-${name}`)}
                        variant="destructive"
                        size="xs"
                        class="h-6 w-6 px-0"
                        disabled={busy()}
                        onPress={() => props.onRemoveRemote?.(current())}
                        accessibilityLabel={t("gitView.header.removeRemoteAria", { name })}
                      >
                        {() => props.removingRemoteName === name
                          ? <Spinner testID={id(`remove-spinner-${name}`)} class="size-3.5" />
                          : <Icon name="close" class="size-3.5" />}
                      </Button>
                    </TooltipPressable>
                  </Tooltip>
                ) : null}
              </View>
            </DropdownMenuItem>
          );
        }}</Each>
      </DropdownMenu>
    </View>
  );
}
