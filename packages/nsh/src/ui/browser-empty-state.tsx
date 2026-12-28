import { computed, effect, Image, inputModality, platform, signal, Text, View } from "nsh";

import type { DevServerDiscovery } from "@/lib/browser/devServers";

import { touchType } from "../host/touch-type";
import { direction, getInlineStartSide, t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { OpenChamberLogo } from "./openchamber-logo/openchamber-logo";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";

export type BrowserServer = {
  url: string;
  port: number;
  address: string;
  announced: boolean;
  loopback: boolean;
  outsideWork: boolean;
  notWebPage: boolean;
  browserProcess: boolean;
  command?: string;
  page?: { title: string | null; icon: string | null } | null;
};

type ServerGroup = {
  folderPath: string | null;
  folderName: string | null;
  folderIsWorktree: boolean;
  servers: readonly BrowserServer[];
};

export type BrowserEmptyStateProps = {
  onOpen: (url: string) => void;
  directory?: string;
  visible: boolean;
  fetchDevServers?: (signal: AbortSignal, directory: string) => Promise<DevServerDiscovery>;
  resolveServers?: (input: {
    discovery: DevServerDiscovery;
    directory: string;
    isVisible: (server: BrowserServer) => boolean;
  }) => { groups: readonly ServerGroup[]; hiddenCount: number; hasAnnouncements: boolean };
  clearAnnouncedDevServers?: (directory: string) => void;
  hiddenPorts?: readonly number[];
  hideDevServerPort?: (port: number) => void;
  showHiddenDevServerPorts?: () => void;
  remoteOnly?: boolean;
  previewUnreachable?: boolean;
  insideSpace?: boolean;
  spaceMark?: string | null;
  spaceStopped?: boolean;
  mobileSurface?: boolean;
  pointerCoarse?: boolean;
  testID?: string;
};

const REFRESH_INTERVAL_MS = 2_000;
const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const EMPTY_SERVERS = { groups: [], hiddenCount: 0, hasAnnouncements: false };
const READY_EMPTY: DevServerDiscovery = { kind: "ready", servers: [] };

function BrowserServerRow(props: {
  server: BrowserServer;
  unreachable: boolean;
  insideSpace: boolean;
  spaceLabel?: string;
  previewLabel?: string;
  mobile: boolean;
  coarse?: boolean;
  testID?: string;
  hideID?: string;
  onOpen: () => void;
  onHide: () => void;
}) {
  const server = () => props.server;
  const title = () => server().page?.title || server().command || server().address;
  const details = () => [server().page?.title, server().command].filter(Boolean).join(" · ");
  const hideLabel = () => t("contextPanel.browser.devServers.hide", { port: server().port });
  const name = () => [
    props.spaceLabel,
    title(),
    props.previewLabel,
    title() !== server().address ? server().address : undefined,
  ].filter(Boolean).join(" ");
  const hideFocused = signal(false);
  const keyboardTooltip = signal(false);

  return (
    <View class="group relative flex-row items-center">
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={name()}
        accessibilityState={{ disabled: props.unreachable || undefined }}
        tooltip={details() ? <Text>{details()}</Text> : undefined}
        onPress={props.onOpen}
        class={cx(
          "min-w-0 flex-1 flex-row items-center gap-2 rounded-[7px] px-2 py-1 text-start transition-colors text-oc-title-rest",
          props.mobile ? "min-h-11" : "min-h-8",
          props.unreachable ? "cursor-default opacity-60" : "hover:text-foreground focus-visible:text-foreground",
        )}
      >
        {props.insideSpace ? (
          <View role="image" accessibilityLabel={props.spaceLabel} tooltip={<Text>{props.spaceLabel}</Text>} class="shrink-0 text-muted-foreground">
            <Icon name="instance" class="size-3.5" />
          </View>
        ) : server().page?.icon ? (
          <Image src={server().page?.icon ?? ""} accessibilityElementsHidden class="size-3.5 shrink-0 object-contain" />
        ) : (
          <View accessibilityElementsHidden class="size-3.5 shrink-0">
            <Icon name="global" class="size-3.5 text-muted-foreground" />
          </View>
        )}
        <Text testID={props.testID && `${props.testID}-title`} class={`min-w-0 shrink truncate ${LABEL}`} style={{ writingDirection: "auto" }}>{title()}</Text>
        {props.previewLabel ? (
          <View role="image" accessibilityLabel={props.previewLabel} tooltip={<Text>{props.previewLabel}</Text>} class="shrink-0 text-muted-foreground">
            <Icon name="computer" class="size-3.5" />
          </View>
        ) : null}
        {title() !== server().address ? (
          <Text
            testID={props.testID && `${props.testID}-address`}
            class={cx(
              `ms-auto min-w-0 max-w-[50%] shrink-0 truncate ${MICRO} tabular-nums text-muted-foreground transition-opacity`,
              !server().announced && props.coarse !== true && (hideFocused() ? "opacity-0" : "group-hover:opacity-0"),
              props.coarse === undefined && "pointer-coarse:opacity-100",
            )}
            style={{ writingDirection: "ltr" }}
            tooltip={<Text>{server().address}</Text>}
          >
            {server().address}
          </Text>
        ) : null}
      </View>
      {server().announced ? null : (
        <View
          onFocusIn={() => {
            if (inputModality() !== "keyboard") return;
            hideFocused.set(true);
            keyboardTooltip.set(true);
          }}
          onFocusOut={() => {
            hideFocused.set(false);
            keyboardTooltip.set(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") keyboardTooltip.set(false);
          }}
          captureKeys={keyboardTooltip() ? ["escape"] : undefined}
          class={props.coarse === true ? "shrink-0" : cx("absolute end-0.5", props.coarse === undefined && "pointer-coarse:static pointer-coarse:shrink-0")}
        >
          <Tooltip
            testID={props.hideID && `${props.hideID}-tooltip`}
            sideOffset={6}
            side="top"
            open={keyboardTooltip() ? true : undefined}
            onOpenChange={(open) => {
              if (!open) keyboardTooltip.set(false);
            }}
            content={<Text>{hideLabel()}</Text>}
          >
            <Button
              testID={props.hideID}
              variant="ghost"
              size="icon"
              class={cx(
                "shrink-0 text-muted-foreground",
                props.coarse === true ? "size-11" : "size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                props.coarse === undefined && "pointer-coarse:size-11 pointer-coarse:opacity-100",
              )}
              onPress={props.onHide}
              accessibilityLabel={hideLabel()}
            >
              <Icon name="eye-off" class="size-3.5" />
            </Button>
          </Tooltip>
        </View>
      )}
    </View>
  );
}

export function BrowserEmptyState(props: BrowserEmptyStateProps) {
  const discovery = signal<DevServerDiscovery>({ kind: "loading" });
  const hidden = signal<readonly number[]>([]);
  const showOutsideWork = signal(false);
  const directory = () => props.directory ?? "";
  const unreachable = (server: BrowserServer) => props.remoteOnly === true && server.loopback;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    const fetchServers = props.fetchDevServers;
    const folder = directory();
    if (props.spaceStopped) {
      discovery.set(READY_EMPTY);
      return;
    }
    if (!props.visible || !fetchServers) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      let next: DevServerDiscovery;
      try {
        next = await fetchServers(controller.signal, folder);
      } catch {
        next = { kind: "unavailable" };
      }
      if (controller.signal.aborted) return;
      discovery.set(next);
      if (!controller.signal.aborted) timer = setTimeout(poll, REFRESH_INTERVAL_MS);
    };
    void poll();

    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  });

  const servers = computed(() => {
    const ports = props.hiddenPorts ?? hidden();
    const showOutside = showOutsideWork();
    return props.resolveServers?.({
      discovery: discovery(),
      directory: directory(),
      isVisible: (server) => server.announced || (
        !ports.includes(server.port) && (showOutside || !(server.outsideWork || server.notWebPage || server.browserProcess))
      ),
    }) ?? EMPTY_SERVERS;
  });

  const showHiddenLabel = () => {
    const count = servers().hiddenCount;
    return t(count === 1 ? "contextPanel.browser.devServers.showHiddenSingle" : "contextPanel.browser.devServers.showHiddenPlural", { count });
  };
  const hasServers = () => servers().groups.length > 0 || servers().hiddenCount > 0;
  const previewLabel = () => props.previewUnreachable
    ? t(props.insideSpace ? "contextPanel.browser.devServers.spaceOnlyDesktop" : "contextPanel.browser.devServers.machineOnlyApps")
    : undefined;

  return (
    <View testID={props.testID} class="absolute inset-0 flex-col items-center justify-center gap-5 overflow-hidden bg-background p-6 text-center antialiased">
      <OpenChamberLogo width={110} height={110} label={t("openChamberLogo.aria.logo")} class="shrink-0 opacity-20" />
      <View class="max-w-full shrink-0 flex-col gap-1">
        <Text testID={id("title")} class="text-[14px] leading-[20px] text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{t("contextPanel.browser.empty")}</Text>
        <Text testID={id("hint")} class={`${MICRO} text-muted-foreground`}>{t("contextPanel.browser.emptyHint")}</Text>
      </View>
      <If when={hasServers()}>
        <View class="min-h-0 w-full max-w-lg shrink flex-col gap-1 text-start">
          <View testID={id("servers-title")} class="shrink-0 px-2 pb-1">
            <Text class={`${MICRO} text-muted-foreground`}>
              {t(servers().hasAnnouncements ? "contextPanel.browser.devServers.justStarted" : "contextPanel.browser.devServers.title")}
            </Text>
          </View>
          {!props.previewUnreachable && servers().groups.some((group) => group.servers.some(unreachable)) ? (
            <View testID={id("remote-only")} class="shrink-0 px-2 pb-1">
              <Text class={`${MICRO} text-muted-foreground`}>{t("contextPanel.browser.devServers.remoteOnly")}</Text>
            </View>
          ) : null}
          <ScrollableOverlay outerClass="min-h-0 shrink" class="min-h-0 shrink" contentClass="flex-col gap-3 pe-0.5" disableHorizontal fillContainer={false}>
            <Each of={servers().groups} key={(group) => group.folderPath ?? ""}>
              {(group) => {
                const caption = () => group().folderName ?? (servers().groups.length > 1 ? t("contextPanel.browser.devServers.otherFolders") : null);
                return (
                  <View class="shrink-0 flex-col">
                    {caption() ? (
                      <View
                        class="min-w-0 flex-row items-center gap-1.5 px-2 pb-0.5 text-muted-foreground"
                        tooltip={group().folderPath ? <Text>{group().folderPath}</Text> : undefined}
                      >
                        {group().folderName ? <Icon name={group().folderIsWorktree ? "worktree" : "folder"} class="size-3.5" /> : null}
                        <Text
                          testID={id(`folder-${group().servers[0]?.port}`)}
                          class={`min-w-0 truncate ${LABEL}`}
                          style={{ writingDirection: "auto", textAlign: getInlineStartSide(direction()) }}
                        >
                          {caption()}
                        </Text>
                      </View>
                    ) : null}
                    <Each of={group().servers} key={(server) => server.port}>
                      {(server) => (
                        <BrowserServerRow
                          server={server()}
                          testID={id(`port-${server().port}`)}
                          hideID={id(`hide-${server().port}`)}
                          unreachable={unreachable(server())}
                          insideSpace={props.insideSpace === true}
                          spaceLabel={props.insideSpace ? props.spaceMark ?? t("contextPanel.browser.spaceAddress") : undefined}
                          previewLabel={previewLabel()}
                          mobile={props.mobileSurface ?? platform.idiom === "phone"}
                          coarse={props.pointerCoarse}
                          onOpen={() => {
                            const selected = server();
                            if (unreachable(selected)) return;
                            props.clearAnnouncedDevServers?.(directory());
                            props.onOpen(selected.url);
                          }}
                          onHide={() => {
                            const port = server().port;
                            if (props.hiddenPorts === undefined) hidden.set([...hidden(), port]);
                            props.hideDevServerPort?.(port);
                          }}
                        />
                      )}
                    </Each>
                  </View>
                );
              }}
            </Each>
          </ScrollableOverlay>
          {servers().hiddenCount > 0 ? (
            <Button
              testID={id("show-hidden")}
              variant="link"
              size="xs"
              class={`mt-2 ${touchType() ? "h-[1.4375rem]" : "h-[1.0625rem]"} shrink-0 self-start px-2 py-0 ${MICRO} text-muted-foreground`}
              label={showHiddenLabel()}
              onPress={() => {
                if (props.hiddenPorts === undefined) hidden.set([]);
                props.showHiddenDevServerPorts?.();
                showOutsideWork.set(true);
              }}
            />
          ) : null}
        </View>
      </If>
      {!hasServers() && discovery().kind === "unavailable" ? (
        <Text testID={id("unavailable")} class={`${MICRO} text-muted-foreground`}>{t("contextPanel.browser.devServers.unavailable")}</Text>
      ) : null}
    </View>
  );
}
